import { z } from 'zod'
import {
	EndpointPageSchema,
	FEEDBACK_MAX_BYTES,
	FEEDBACK_PAGE_LIMIT,
	FEEDBACK_SECRET_PATTERN,
	feedbackSecretName,
	type EndpointItemType,
	type EndpointPageType,
	type FeedbackItemType,
	type FeedbackProjectType,
	type FeedbackSourceType,
	type FeedbackTriageType,
} from '../shared/feedback'

// Reads a project's feedback from the endpoint it serves
// (docs/feedback-endpoint.md). The text is held only for the request that
// read it: this module returns it to the route, and nothing here writes it
// to the room, a log or an error message.

/** A project's feedback source, as the room keeps it. */
export type FeedbackSourceRow = {
	project: string
	url: string
	secret: string
	// The cursor before which every item is triaged and old: reading starts
	// here, so a long history is not read on every load.
	settled_cursor: string | null
}

// Shown to the admin as is, so it says what to fix and never quotes what
// the endpoint sent.
export class FeedbackReadError extends Error {}

// The pages with something untriaged that one read follows, the pages it
// follows in all, and how long it may take.
export const FEEDBACK_MAX_PAGES = 5
export const FEEDBACK_HARD_MAX_PAGES = 20
export const FEEDBACK_READ_MS = 15_000
// A triaged item older than this no longer needs reading on every load.
export const FEEDBACK_SETTLED_DAYS = 30
// The items one triage run is given, and how long they stay with it before
// another run may have them.
export const TRIAGE_BATCH = 30
export const TRIAGE_HOLD_MS = 30 * 60_000

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Checks a source URL the admin typed. HTTPS only, except plain HTTP to
 * this machine for a local endpoint, which a deployed Worker cannot reach.
 * The token goes in a header, so the URL may carry no credentials, query
 * or fragment. Returns the URL to keep, or why it is refused.
 */
export function checkSourceUrl(
	raw: string
): { ok: true; url: string } | { ok: false; error: string } {
	let url: URL
	try {
		url = new URL(raw)
	} catch {
		return { ok: false, error: 'That is not a URL' }
	}
	const local = LOOPBACK.has(url.hostname)
	if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
		return { ok: false, error: 'The endpoint must use https' }
	}
	if (url.username || url.password) {
		return { ok: false, error: 'Put no credentials in the URL' }
	}
	if (url.search || url.hash) {
		return {
			ok: false,
			error: 'Leave out the query and fragment: the token goes in a header',
		}
	}
	return { ok: true, url: url.href }
}

/**
 * The token for a project's source, from the Worker's secrets. Only the
 * project's own name (feedbackSecretName) is read, so a source can never
 * name another secret, such as the GitHub App's key.
 */
export function feedbackToken(
	env: Record<string, unknown>,
	source: Pick<FeedbackSourceRow, 'project' | 'secret'>
) {
	const name = source.secret
	if (
		name !== feedbackSecretName(source.project) ||
		!FEEDBACK_SECRET_PATTERN.test(name)
	) {
		return null
	}
	const token = env[name]
	return typeof token === 'string' && token.length > 0 ? token : null
}

// Reads the body up to `max` bytes, and refuses a larger one without
// reading the rest.
async function cappedText(res: Response, max: number, signal: AbortSignal) {
	const declared = Number(res.headers.get('content-length'))
	if (declared > max) throw tooLarge()
	if (!res.body) return ''
	let size = 0
	const counted = res.body.pipeThrough(
		new TransformStream<Uint8Array, Uint8Array>({
			transform(chunk, controller) {
				size += chunk.byteLength
				if (size > max) controller.error(tooLarge())
				else controller.enqueue(chunk)
			},
		})
	)
	try {
		return await new Response(counted).text()
	} catch (error) {
		if (size > max) throw tooLarge()
		if (signal.aborted) throw timedOut()
		throw new FeedbackReadError('The endpoint stopped part way through', {
			cause: error,
		})
	}
}

const timedOut = () =>
	new FeedbackReadError(
		`The endpoint did not answer within ${FEEDBACK_READ_MS / 1000} seconds`
	)

const tooLarge = () =>
	new FeedbackReadError(
		`The endpoint answered more than ${FEEDBACK_MAX_BYTES / 1_000_000} MB`
	)

// Where a page failed its schema, by field path only: the values are the
// endpoint's, so they stay out of the message.
function schemaError(error: z.ZodError) {
	const where = error.issues
		.slice(0, 3)
		.map((issue) => issue.path.join('.') || '(the answer)')
		.join(', ')
	return new FeedbackReadError(
		`The endpoint's answer does not follow the feedback format, at ${where}`
	)
}

export type Fetcher = (input: string, init: RequestInit) => Promise<Response>

/** One request to a project's endpoint, checked against EndpointPageSchema. */
export async function readFeedbackPage(
	source: { url: string; token: string },
	since: string | null,
	options: { fetch: Fetcher; signal: AbortSignal; limit?: number }
): Promise<EndpointPageType> {
	const url = new URL(source.url)
	url.searchParams.set('limit', String(options.limit ?? FEEDBACK_PAGE_LIMIT))
	if (since !== null) url.searchParams.set('since', since)
	let res: Response
	try {
		res = await options.fetch(url.href, {
			headers: {
				authorization: `Bearer ${source.token}`,
				accept: 'application/json',
			},
			redirect: 'manual',
			signal: options.signal,
		})
	} catch {
		throw options.signal.aborted
			? timedOut()
			: new FeedbackReadError('The endpoint could not be reached')
	}
	if (res.status >= 300 && res.status < 400) {
		await res.body?.cancel()
		throw new FeedbackReadError(
			'The endpoint redirected. Set the URL it redirects to, if it is the same app'
		)
	}
	if (res.status === 401 || res.status === 403) {
		await res.body?.cancel()
		throw new FeedbackReadError(
			`The endpoint refused the token (${res.status}). Check the secret`
		)
	}
	if (!res.ok) {
		await res.body?.cancel()
		throw new FeedbackReadError(`The endpoint answered ${res.status}`)
	}
	const text = await cappedText(res, FEEDBACK_MAX_BYTES, options.signal)
	let body: unknown
	try {
		body = JSON.parse(text)
	} catch {
		throw new FeedbackReadError('The endpoint did not answer JSON')
	}
	const page = EndpointPageSchema.safeParse(body)
	if (!page.success) throw schemaError(page.error)
	if (page.data.items.length > (options.limit ?? FEEDBACK_PAGE_LIMIT)) {
		throw new FeedbackReadError(
			'The endpoint sent more items than it was asked for'
		)
	}
	return page.data
}

export type FeedbackRead = {
	items: Array<EndpointItemType>
	// The cursor that follows each page, in order.
	pages: Array<{ ids: Array<string>; next: string | null }>
	// It stopped at a page cap with more to read.
	more: boolean
}

/**
 * Reads a project's items from `since` on, for FEEDBACK_READ_MS at most. A
 * page whose items are all triaged does not count toward `maxPages`, so
 * many recent triaged items cannot hide the untriaged ones after them;
 * `hardMaxPages` bounds the whole read. An id the endpoint repeats counts
 * once.
 */
export async function readFeedback(
	source: { url: string; token: string },
	since: string | null,
	options: {
		fetch: Fetcher
		isTriaged?: (id: string) => boolean
		maxPages?: number
		hardMaxPages?: number
		timeoutMs?: number
		limit?: number
	}
): Promise<FeedbackRead> {
	const signal = AbortSignal.timeout(options.timeoutMs ?? FEEDBACK_READ_MS)
	const maxPages = options.maxPages ?? FEEDBACK_MAX_PAGES
	const hardMaxPages = options.hardMaxPages ?? FEEDBACK_HARD_MAX_PAGES
	const isTriaged = options.isTriaged ?? (() => false)
	const limit = options.limit ?? FEEDBACK_PAGE_LIMIT
	const seen = new Set<string>()
	const read: FeedbackRead = { items: [], pages: [], more: false }
	let counted = 0
	const readFrom = async (cursor: string | null): Promise<FeedbackRead> => {
		if (counted === maxPages || read.pages.length === hardMaxPages) {
			read.more = true
			return read
		}
		const { items, next } = await readFeedbackPage(source, cursor, {
			fetch: options.fetch,
			signal,
			limit,
		})
		const fresh = items.filter((item) => !seen.has(item.id))
		for (const item of fresh) seen.add(item.id)
		read.items.push(...fresh)
		read.pages.push({ ids: items.map((item) => item.id), next })
		if (!items.every((item) => isTriaged(item.id))) counted++
		// A short page is the last one, and a cursor that does not move would
		// loop.
		if (items.length < limit || next === null || next === cursor) return read
		return readFrom(next)
	}
	return readFrom(since)
}

/**
 * How far the next read can start: the cursor after the last of the
 * leading pages whose items are all settled, or `from` when the first page
 * has one that is not.
 */
export function settledCursor(
	read: FeedbackRead,
	from: string | null,
	isSettled: (id: string) => boolean
) {
	let cursor = from
	for (const page of read.pages) {
		if (page.next === null || !page.ids.every(isSettled)) break
		cursor = page.next
	}
	return cursor
}

/** Triaged, and sent long enough ago that it can drop off the page. */
export function settledIds(
	items: Array<EndpointItemType>,
	triaged: Set<string>,
	now: Date
) {
	const before = now.getTime() - FEEDBACK_SETTLED_DAYS * 86_400_000
	return new Set(
		items
			.filter(
				(item) =>
					triaged.has(item.id) && new Date(item.created_at).getTime() < before
			)
			.map((item) => item.id)
	)
}

/** Newest first, each with its triage; only untriaged ones when `open`. */
export function feedbackItems(
	items: Array<EndpointItemType>,
	triage: Array<FeedbackTriageType>,
	open: boolean
): Array<FeedbackItemType> {
	const triageOf = new Map(triage.map((row) => [row.feedback_id, row]))
	return items
		.map((item) => ({ ...item, triage: triageOf.get(item.id) ?? null }))
		.filter((item) => !open || !item.triage)
		.toSorted((a, b) => b.created_at.localeCompare(a.created_at))
}

/**
 * What a triage run is told about its project: which project to pass to the
 * GitHub tools, and which repositories that reaches.
 */
export function triageAbout(project: {
	key: string
	name: string
	repos: Array<string>
}) {
	const about = `These items are from ${project.name} (\`${project.key}\`).`
	if (!project.repos.length) {
		return `${about} It has no repository on GitHub, so use for_admin where you would use filed or planned.`
	}
	return `${about} Pass project "${project.key}" to the GitHub tools; it has ${project.repos.join(', ')}.`
}

/**
 * The oldest untriaged items, as a triage run reads them. `link` stays out:
 * the run has no use for it.
 */
export function triageBatch(
	items: Array<EndpointItemType>,
	triaged: Set<string>,
	size = TRIAGE_BATCH
) {
	return items
		.filter((item) => !triaged.has(item.id))
		.toSorted((a, b) => a.created_at.localeCompare(b.created_at))
		.slice(0, size)
		.map(({ id, created_at, kind, lang, user, page, message }) => ({
			id,
			created_at,
			kind,
			lang,
			user,
			page,
			message,
		}))
}

/** What reading a project's feedback needs from the room. */
export type FeedbackRoom = {
	feedbackTriage(project: string): Promise<Array<FeedbackTriageType>>
	settleFeedback(
		source: { project: string; url: string },
		cursor: string | null
	): Promise<void>
}

export type FeedbackDeps = {
	env: Record<string, unknown>
	fetch: Fetcher
	room: FeedbackRoom
	now: Date
}

/**
 * Reads a project's items from its settled cursor, with the crew's triage,
 * and moves the cursor past what has settled. Throws FeedbackReadError.
 */
export async function readProjectFeedback(
	source: FeedbackSourceRow,
	deps: FeedbackDeps
) {
	const token = feedbackToken(deps.env, source)
	if (!token) {
		throw new FeedbackReadError(
			`The token is not set. Set the Worker secret ${source.secret}`
		)
	}
	const triage = await deps.room.feedbackTriage(source.project)
	const triaged = new Set(triage.map((row) => row.feedback_id))
	const read = await readFeedback(
		{ url: source.url, token },
		source.settled_cursor,
		{ fetch: deps.fetch, isTriaged: (id) => triaged.has(id) }
	)
	const settled = settledIds(read.items, triaged, deps.now)
	const cursor = settledCursor(read, source.settled_cursor, (id) =>
		settled.has(id)
	)
	if (cursor !== source.settled_cursor) {
		await deps.room.settleFeedback(source, cursor)
	}
	return { read, triage, triaged }
}

/** The source as the app may see it: never the token. */
export const sourceView = (
	source: FeedbackSourceRow,
	env: Record<string, unknown>
): FeedbackSourceType => ({
	url: source.url,
	secret: source.secret,
	token_set: feedbackToken(env, source) !== null,
})

/** One project's section of the Feedback page. A failed read is its `error`. */
export async function projectFeedback(
	project: { key: string; name: string },
	source: FeedbackSourceRow | undefined,
	deps: FeedbackDeps & { open: boolean }
): Promise<FeedbackProjectType> {
	const section = {
		key: project.key,
		name: project.name,
		source: source ? sourceView(source, deps.env) : null,
		error: null,
		items: [],
		untriaged: 0,
		more: false,
	}
	if (!source) return section
	try {
		const { read, triage, triaged } = await readProjectFeedback(source, deps)
		return {
			...section,
			items: feedbackItems(read.items, triage, deps.open),
			untriaged: read.items.filter((item) => !triaged.has(item.id)).length,
			more: read.more,
		}
	} catch (error) {
		if (!(error instanceof FeedbackReadError)) throw error
		return { ...section, error: error.message }
	}
}

/** How many of a project's items wait for triage, for the weekly meeting. */
export type FeedbackWaitingType = {
	project: string
	// `none`: the project has no source; `error`: it could not be read.
	state: 'none' | 'error' | 'ok'
	waiting: number
	// When the oldest waiting item was sent, if any.
	oldest: string | null
	// More pages were left unread, so `waiting` is at least this.
	more: boolean
}

/**
 * Counts a project's untriaged items. Only the count and the oldest date
 * leave this function, never an item's text: the weekly meeting that reads them
 * runs in a conversation that can act.
 */
export async function feedbackWaiting(
	project: string,
	source: FeedbackSourceRow | undefined,
	deps: FeedbackDeps
): Promise<FeedbackWaitingType> {
	const none = { project, waiting: 0, oldest: null, more: false }
	if (!source) return { ...none, state: 'none' }
	try {
		const { read, triaged } = await readProjectFeedback(source, deps)
		const waiting = read.items.filter((item) => !triaged.has(item.id))
		return {
			project,
			state: 'ok',
			waiting: waiting.length,
			oldest: waiting.map((item) => item.created_at).toSorted()[0] ?? null,
			more: read.more,
		}
	} catch (error) {
		console.error('Could not count feedback for the weekly meeting', error)
		return { ...none, state: 'error' }
	}
}
