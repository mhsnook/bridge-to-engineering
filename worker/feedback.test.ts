import { describe, expect, it, vi } from 'vitest'
import {
	FAKE_FEEDBACK_TOKEN,
	fakeFeedbackEndpoint,
	fakeFeedbackItems,
	type FakeItem,
} from '../scripts/fake-feedback-endpoint'
import { EndpointPageSchema, type FeedbackTriageType } from '../shared/feedback'
import {
	checkSourceUrl,
	feedbackItems,
	feedbackToken,
	feedbackWaiting,
	FeedbackReadError,
	projectFeedback,
	readFeedback,
	readFeedbackPage,
	settledCursor,
	settledIds,
	triageAbout,
	triageBatch,
	type FeedbackDeps,
	type FeedbackSourceRow,
	type Fetcher,
} from './feedback'

const ENDPOINT = 'https://app.example/api/feedback'
const source = { url: ENDPOINT, token: FAKE_FEEDBACK_TOKEN }
const signal = () => AbortSignal.timeout(5000)

// Answers every request with the fake endpoint, and records what was asked.
function fakeFetch(items?: Array<FakeItem>, token?: string) {
	const calls: Array<{ url: string; init: RequestInit }> = []
	const fetch: Fetcher = (url, init) => {
		calls.push({ url, init })
		return Promise.resolve(
			fakeFeedbackEndpoint(new Request(url, init), { items, token })
		)
	}
	return { fetch, calls }
}

const answer =
	(body: BodyInit | null, init?: ResponseInit): Fetcher =>
	() =>
		Promise.resolve(new Response(body, init))

const triage = (id: string, project = 'sunlo'): FeedbackTriageType => ({
	project,
	feedback_id: id,
	outcome: 'filed',
	room: 'product-1',
	issue: 880,
	repo: null,
	note: null,
	agent: 'product-1',
	at: '2026-11-23T07:00:00.000Z',
})

// Never answers, and fails once the read's signal aborts.
const hang: Fetcher = (_url, init) =>
	new Promise((_resolve, reject) =>
		init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
	)

const many = (count: number) =>
	Array.from({ length: count }, (_, index) => ({
		id: `fb-${index}`,
		created_at: new Date(Date.UTC(2026, 0, 1) + index * 60_000).toISOString(),
		kind: 'bug',
		message: `item ${index}`,
	}))

// One item with these fields, through the endpoint's schema.
const one = (fields: Partial<FakeItem>) =>
	EndpointPageSchema.safeParse({
		items: [
			{
				id: 'x',
				created_at: '2026-11-23T05:00:00Z',
				kind: 'bug',
				message: 'm',
				...fields,
			},
		],
		next: null,
	})

// Sends the start of a body, then nothing until the read's signal aborts.
const slow: Fetcher = (_url, init) => {
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(new TextEncoder().encode('{"items":['))
			init.signal?.addEventListener('abort', () =>
				controller.error(new Error('aborted'))
			)
		},
	})
	return Promise.resolve(new Response(body))
}

describe('checkSourceUrl', () => {
	it('keeps an https URL', () => {
		expect(checkSourceUrl(ENDPOINT)).toEqual({ ok: true, url: ENDPOINT })
	})

	it('refuses plain http except to this machine', () => {
		expect(checkSourceUrl('http://app.example/feedback').ok).toBe(false)
		expect(checkSourceUrl('http://127.0.0.1:8790/feedback').ok).toBe(true)
		expect(checkSourceUrl('http://localhost:8790/feedback').ok).toBe(true)
		expect(checkSourceUrl('http://localhost.app.example/feedback').ok).toBe(
			false
		)
	})

	it('refuses credentials, a query or a fragment in the URL', () => {
		expect(checkSourceUrl('https://me:pw@app.example/feedback').ok).toBe(false)
		expect(checkSourceUrl('https://app.example/feedback?key=1').ok).toBe(false)
		expect(checkSourceUrl('https://app.example/feedback#x').ok).toBe(false)
		expect(checkSourceUrl('javascript:alert(1)').ok).toBe(false)
		expect(checkSourceUrl('not a url').ok).toBe(false)
	})
})

describe('feedbackToken', () => {
	const env = {
		FEEDBACK_TOKEN_SUNLO: 'sunlo-token',
		FEEDBACK_TOKEN_MY_APP: 'my-app-token',
		GITHUB_APP_PRIVATE_KEY: 'a key',
	}

	it("reads only the project's own secret", () => {
		expect(
			feedbackToken(env, { project: 'sunlo', secret: 'FEEDBACK_TOKEN_SUNLO' })
		).toBe('sunlo-token')
		expect(
			feedbackToken(env, { project: 'my-app', secret: 'FEEDBACK_TOKEN_MY_APP' })
		).toBe('my-app-token')
	})

	it("never reads another project's secret, or any other", () => {
		expect(
			feedbackToken(env, { project: 'my-app', secret: 'FEEDBACK_TOKEN_SUNLO' })
		).toBeNull()
		expect(
			feedbackToken(env, { project: 'sunlo', secret: 'GITHUB_APP_PRIVATE_KEY' })
		).toBeNull()
		expect(
			feedbackToken(env, { project: 'other', secret: 'FEEDBACK_TOKEN_OTHER' })
		).toBeNull()
	})
})

describe('readFeedbackPage', () => {
	it('sends the token in a header and the cursor and limit in the query', async () => {
		const { fetch, calls } = fakeFetch()
		const page = await readFeedbackPage(source, null, {
			fetch,
			signal: signal(),
		})
		expect(page.items.map((item) => item.id)).toEqual([
			'fb-001',
			'fb-002',
			'fb-003',
			'fb-004',
			'fb-005',
		])
		const sent = new URL(calls[0].url)
		expect(sent.searchParams.get('limit')).toBe('100')
		expect(sent.searchParams.has('since')).toBe(false)
		expect(calls[0].init.headers).toMatchObject({
			authorization: `Bearer ${FAKE_FEEDBACK_TOKEN}`,
		})
		expect(calls[0].init.redirect).toBe('manual')
	})

	it('fills in what an item left out, and keeps text as text', async () => {
		const { fetch } = fakeFetch()
		const page = await readFeedbackPage(source, null, {
			fetch,
			signal: signal(),
		})
		const last = page.items[4]
		expect(last).toMatchObject({
			page: null,
			lang: null,
			user: null,
			link: null,
		})
		expect(page.items[2].message).toContain('<script>')
	})

	it('cuts a long message and drops control characters', async () => {
		const { fetch } = fakeFetch([
			{
				id: 'x',
				created_at: '2026-11-23T05:00:00Z',
				kind: 'bug',
				message: `a\u0000b\u001b[31m\n${'y'.repeat(5000)}`,
			},
		])
		const [item] = (
			await readFeedbackPage(source, null, { fetch, signal: signal() })
		).items
		expect(item.message.startsWith('ab[31m\ny')).toBe(true)
		expect(item.message).toHaveLength(4000)
		expect(item.created_at).toBe('2026-11-23T05:00:00.000Z')
	})

	it('refuses a wrong token, a redirect and an error, without reading their body', async () => {
		const wrong = fakeFetch(undefined, 'another')
		await expect(
			readFeedbackPage(source, null, { fetch: wrong.fetch, signal: signal() })
		).rejects.toThrow('refused the token (401)')
		await expect(
			readFeedbackPage(source, null, {
				fetch: answer(null, {
					status: 302,
					headers: { location: 'https://elsewhere.example/' },
				}),
				signal: signal(),
			})
		).rejects.toThrow('redirected')
		await expect(
			readFeedbackPage(source, null, {
				fetch: answer('secret stack trace', { status: 500 }),
				signal: signal(),
			})
		).rejects.toThrow(/^The endpoint answered 500$/)
	})

	it('refuses an answer over the size cap', async () => {
		const big = JSON.stringify({
			items: [],
			next: null,
			pad: 'x'.repeat(1_100_000),
		})
		await expect(
			readFeedbackPage(source, null, { fetch: answer(big), signal: signal() })
		).rejects.toThrow('more than 1 MB')
		await expect(
			readFeedbackPage(source, null, {
				fetch: answer('{}', { headers: { 'content-length': '2000000' } }),
				signal: signal(),
			})
		).rejects.toThrow('more than 1 MB')
	})

	it('names where an answer is wrong, but never what it held', async () => {
		const bad = JSON.stringify({
			items: [
				{
					id: 'has space',
					created_at: 'yesterday',
					kind: 'Bug!',
					message: 'm',
				},
			],
			next: null,
		})
		const error = await readFeedbackPage(source, null, {
			fetch: answer(bad),
			signal: signal(),
		}).catch((e: unknown) => e)
		expect(error).toBeInstanceOf(FeedbackReadError)
		expect((error as Error).message).toContain('items.0.id')
		expect((error as Error).message).not.toContain('has space')
		expect((error as Error).message).not.toContain('yesterday')
		await expect(
			readFeedbackPage(source, null, {
				fetch: answer('<html>'),
				signal: signal(),
			})
		).rejects.toThrow('did not answer JSON')
	})

	it('refuses a link that is not https', async () => {
		const { fetch } = fakeFetch([
			{
				id: 'x',
				created_at: '2026-11-23T05:00:00Z',
				kind: 'bug',
				message: 'm',
				link: 'javascript:alert(1)',
			},
		])
		await expect(
			readFeedbackPage(source, null, { fetch, signal: signal() })
		).rejects.toThrow('items.0.link')
	})

	it('says when the endpoint does not answer in time', async () => {
		await expect(
			readFeedbackPage(source, null, {
				fetch: hang,
				signal: AbortSignal.timeout(10),
			})
		).rejects.toThrow('did not answer within')
	})
})

describe('item fields', () => {
	it('cuts by characters, never inside one', () => {
		const page = one({ message: '😀'.repeat(5000) })
		const message = page.success ? page.data.items[0].message : ''
		expect(Array.from(message)).toHaveLength(4000)
		expect(message).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
	})

	it('takes any user reference as text, and any date it can read', () => {
		const page = one({
			user: 'राहुल smith',
			created_at: '2026-11-23T10:30:00+05:30',
			lang: 'pt_BR',
		})
		expect(page.success && page.data.items[0]).toMatchObject({
			user: 'राहुल smith',
			created_at: '2026-11-23T05:00:00.000Z',
		})
		expect(one({ created_at: 'yesterday' }).success).toBe(false)
	})

	it('drops the bidirectional overrides that would disguise text', () => {
		const page = one({ message: 'a\u202eb\u2066c' })
		expect(page.success && page.data.items[0].message).toBe('abc')
	})
})

describe('a slow body', () => {
	it('says it ran out of time, not that the endpoint broke off', async () => {
		await expect(
			readFeedbackPage(source, null, {
				fetch: slow,
				signal: AbortSignal.timeout(20),
			})
		).rejects.toThrow('did not answer within')
	})
})

describe('readFeedback', () => {
	it('follows the cursor until a short page', async () => {
		const { fetch, calls } = fakeFetch(many(5))
		const read = await readFeedback(source, null, { fetch, limit: 2 })
		expect(read.items.map((item) => item.id)).toEqual([
			'fb-0',
			'fb-1',
			'fb-2',
			'fb-3',
			'fb-4',
		])
		expect(calls).toHaveLength(3)
		expect(read.more).toBe(false)
		expect(read.pages.map((page) => page.ids.length)).toEqual([2, 2, 1])
	})

	it('stops after the most pages one read may take', async () => {
		const { fetch, calls } = fakeFetch(many(20))
		const read = await readFeedback(source, null, {
			fetch,
			limit: 2,
			maxPages: 3,
		})
		expect(calls).toHaveLength(3)
		expect(read.items).toHaveLength(6)
		expect(read.more).toBe(true)
	})

	it('reads past pages that are all triaged, up to the hard cap', async () => {
		const { fetch, calls } = fakeFetch(many(20))
		const triaged = new Set(many(12).map((item) => item.id))
		const read = await readFeedback(source, null, {
			fetch,
			limit: 2,
			maxPages: 2,
			isTriaged: (id) => triaged.has(id),
		})
		// Six triaged pages, then two with something untriaged.
		expect(calls).toHaveLength(8)
		expect(read.items.map((item) => item.id)).toContain('fb-15')
		expect(read.more).toBe(true)
		const capped = await readFeedback(source, null, {
			fetch: fakeFetch(many(20)).fetch,
			limit: 2,
			maxPages: 2,
			hardMaxPages: 4,
			isTriaged: () => true,
		})
		expect(capped.pages).toHaveLength(4)
		expect(capped.more).toBe(true)
	})

	it('stops when the cursor does not move', async () => {
		const fetch = vi.fn<Fetcher>(() =>
			Promise.resolve(
				new Response(JSON.stringify({ items: many(2), next: 'same' }))
			)
		)
		const read = await readFeedback(source, 'same', { fetch, limit: 2 })
		expect(read.items).toHaveLength(2)
		expect(fetch).toHaveBeenCalledTimes(1)
	})
})

describe('settling', () => {
	const now = new Date('2026-12-02T00:00:00Z')
	const items = EndpointPageSchema.parse({
		items: fakeFeedbackItems(now.getTime()),
		next: null,
	}).items

	it('settles only triaged items older than the settled window', () => {
		const settled = settledIds(items, new Set(['fb-001', 'fb-003']), now)
		expect([...settled]).toEqual(['fb-001'])
	})

	it('moves the cursor past whole pages that have settled', () => {
		const read = {
			items,
			more: false,
			pages: [
				{ ids: ['fb-001', 'fb-002'], next: 'c2' },
				{ ids: ['fb-003', 'fb-004'], next: 'c4' },
				{ ids: ['fb-005'], next: 'c5' },
			],
		}
		expect(settledCursor(read, null, () => true)).toBe('c5')
		expect(settledCursor(read, 'c0', (id) => id !== 'fb-002')).toBe('c0')
		expect(settledCursor(read, null, (id) => id !== 'fb-004')).toBe('c2')
	})
})

describe('feedbackItems and triageBatch', () => {
	const items = fakeFeedbackItems(new Date('2026-12-02T00:00:00Z').getTime())
	const parsed = EndpointPageSchema.parse({ items, next: null }).items

	it('lists newest first with each triage, or only what waits', () => {
		const all = feedbackItems(parsed, [triage('fb-002')], false)
		expect(all.map((item) => item.id)).toEqual([
			'fb-005',
			'fb-004',
			'fb-003',
			'fb-002',
			'fb-001',
		])
		expect(all[3].triage?.issue).toBe(880)
		const open = feedbackItems(parsed, [triage('fb-002')], true)
		expect(open.map((item) => item.id)).not.toContain('fb-002')
	})

	it('hands a triage run the oldest untriaged items, without links', () => {
		const batch = triageBatch(parsed, new Set(['fb-001']), 2)
		expect(batch.map((item) => item.id)).toEqual(['fb-002', 'fb-003'])
		expect(Object.keys(batch[0]).toSorted()).toEqual([
			'created_at',
			'id',
			'kind',
			'lang',
			'message',
			'page',
			'user',
		])
	})
})

describe('triageAbout', () => {
	it('names the project to pass to the GitHub tools, and its repositories', () => {
		expect(
			triageAbout({ key: 'tide', name: 'Tide', repos: ['me/tide', 'me/web'] })
		).toBe(
			'These items are from Tide (`tide`). Pass project "tide" to the GitHub tools; it has me/tide, me/web.'
		)
	})

	it('keeps a project with no repository off filed and planned', () => {
		expect(triageAbout({ key: 'tide', name: 'Tide', repos: [] })).toContain(
			'use for_admin'
		)
	})
})

describe('projectFeedback', () => {
	const now = new Date('2026-12-02T00:00:00Z')
	const row: FeedbackSourceRow = {
		project: 'sunlo',
		url: ENDPOINT,
		secret: 'FEEDBACK_TOKEN_SUNLO',
		settled_cursor: null,
	}
	const deps = (fetch: Fetcher, triaged: Array<string> = []) => {
		const settle = vi.fn(() => Promise.resolve())
		const d: FeedbackDeps & { open: boolean } = {
			env: { FEEDBACK_TOKEN_SUNLO: FAKE_FEEDBACK_TOKEN },
			fetch,
			room: {
				feedbackTriage: () => Promise.resolve(triaged.map((id) => triage(id))),
				settleFeedback: settle,
			},
			now,
			open: true,
		}
		return { d, settle }
	}
	const project = { key: 'sunlo', name: 'Sunlo' }

	it('says a project has no source, and asks for nothing', async () => {
		const { fetch, calls } = fakeFetch()
		const section = await projectFeedback(project, undefined, deps(fetch).d)
		expect(section).toMatchObject({ source: null, error: null, items: [] })
		expect(calls).toHaveLength(0)
	})

	it('reads, counts what waits, and settles what is old and triaged', async () => {
		const { fetch } = fakeFetch(fakeFeedbackItems(now.getTime()))
		const { d, settle } = deps(fetch, [
			'fb-001',
			'fb-002',
			'fb-003',
			'fb-004',
			'fb-005',
		])
		const section = await projectFeedback(project, row, d)
		expect(section.error).toBeNull()
		expect(section.untriaged).toBe(0)
		expect(section.source).toEqual({
			url: ENDPOINT,
			secret: 'FEEDBACK_TOKEN_SUNLO',
			token_set: true,
		})
		// Three of five are recent, so the one short page does not settle.
		expect(settle).not.toHaveBeenCalled()
	})

	it('starts from the settled cursor, and moves it once a page settles', async () => {
		const old = fakeFeedbackItems(now.getTime() - 90 * 86_400_000)
		const { fetch, calls } = fakeFetch(old)
		const { d, settle } = deps(
			fetch,
			old.map((item) => item.id)
		)
		await projectFeedback(
			project,
			{ ...row, settled_cursor: 'YWZ0ZXI6MA==' },
			d
		)
		expect(new URL(calls[0].url).searchParams.get('since')).toBe('YWZ0ZXI6MA==')
		expect(settle).toHaveBeenCalledWith(
			expect.objectContaining({ project: 'sunlo', url: ENDPOINT }),
			btoa('after:4')
		)
	})

	it("turns a failed read into the section's error", async () => {
		const { d } = deps(answer('nope', { status: 503 }))
		const section = await projectFeedback(project, row, d)
		expect(section.error).toBe('The endpoint answered 503')
		expect(section.items).toEqual([])
	})

	it('names the secret to set when it is missing, and asks nothing', async () => {
		const { fetch, calls } = fakeFetch()
		const { d } = deps(fetch)
		const section = await projectFeedback(project, row, { ...d, env: {} })
		expect(section.error).toContain('FEEDBACK_TOKEN_SUNLO')
		expect(section.source?.token_set).toBe(false)
		expect(calls).toHaveLength(0)
	})
})

describe('feedbackWaiting', () => {
	const now = new Date('2026-12-02T00:00:00Z')
	const row: FeedbackSourceRow = {
		project: 'sunlo',
		url: ENDPOINT,
		secret: 'FEEDBACK_TOKEN_SUNLO',
		settled_cursor: null,
	}
	const deps = (fetch: Fetcher, triaged: Array<string> = []): FeedbackDeps => ({
		env: { FEEDBACK_TOKEN_SUNLO: FAKE_FEEDBACK_TOKEN },
		fetch,
		room: {
			feedbackTriage: () => Promise.resolve(triaged.map((id) => triage(id))),
			settleFeedback: () => Promise.resolve(),
		},
		now,
	})

	it('counts what waits and dates the oldest, with none of the text', async () => {
		const items = fakeFeedbackItems(now.getTime())
		const { fetch } = fakeFetch(items)
		const waiting = await feedbackWaiting('sunlo', row, deps(fetch, ['fb-001']))
		const untriaged = items.filter((item) => item.id !== 'fb-001')
		expect(waiting).toEqual({
			project: 'sunlo',
			state: 'ok',
			waiting: untriaged.length,
			oldest: untriaged
				.map((item) => new Date(item.created_at).toISOString())
				.toSorted()[0],
			more: false,
		})
		const said = JSON.stringify(waiting)
		for (const item of items) expect(said).not.toContain(item.message)
	})

	it('says when there is no source, or the read failed', async () => {
		const { fetch, calls } = fakeFetch()
		expect(
			await feedbackWaiting('sunlo', undefined, deps(fetch))
		).toMatchObject({ state: 'none', waiting: 0 })
		expect(calls).toHaveLength(0)
		const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
		expect(
			await feedbackWaiting('sunlo', row, deps(answer('nope', { status: 503 })))
		).toMatchObject({ state: 'error', waiting: 0, oldest: null })
		quiet.mockRestore()
	})
})
