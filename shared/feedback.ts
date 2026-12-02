import { z } from 'zod'
import { roomKeys, type RoomKey } from './crew'

// Feedback that people send from inside a project's own app. The project
// keeps it and serves it from an endpoint of its own (docs/feedback-endpoint.md);
// the Worker reads that endpoint when the Feedback page loads or a triage
// run starts, and keeps none of the text. The crew's triage of each item
// lives in the CrewRoom, keyed by project and the item's id. Imported by the
// Worker and by the app.

// The kinds the room knows a label and an owner for. A project may send
// others; they show as written and go to the default owner.
export const feedbackKinds = ['bug', 'feature', 'library'] as const

export const feedbackKindLabels: Record<string, string> = {
	bug: 'Bug',
	feature: 'Feature idea',
	library: 'Library need',
}
export const feedbackKindLabel = (kind: string) =>
	Object.hasOwn(feedbackKindLabels, kind) ? feedbackKindLabels[kind] : kind

// The room that triages a kind of feedback unless an agent hands it on.
export const feedbackRoomOf: Record<(typeof feedbackKinds)[number], RoomKey> = {
	bug: 'product-1',
	feature: 'product-1',
	library: 'library-1',
}
export const FEEDBACK_DEFAULT_ROOM: RoomKey = 'product-1'

export const feedbackOutcomes = [
	'filed',
	'planned',
	'duplicate',
	'for_admin',
	'not_planned',
	'spam',
] as const
export type FeedbackOutcome = (typeof feedbackOutcomes)[number]

// Shown to the admin, and in the triage tool's description for the agents.
export const feedbackOutcomeLabels: Record<FeedbackOutcome, string> = {
	filed: 'Filed on GitHub',
	planned: 'Planned',
	duplicate: 'Duplicate',
	for_admin: 'For the admin',
	not_planned: 'Not planned',
	spam: 'Spam',
}

// ---------------------------------------------------------------------------
// The endpoint a project serves. Everything in its answer is untrusted text.

// Ready Room asks for at most this many items a page.
export const FEEDBACK_PAGE_LIMIT = 100
// An answer larger than this is refused unread.
export const FEEDBACK_MAX_BYTES = 1_000_000
// Longer messages, pages and user references are cut to these lengths,
// in characters.
export const FEEDBACK_MESSAGE_MAX = 4000
export const FEEDBACK_PAGE_MAX = 500
export const FEEDBACK_USER_MAX = 128

const FeedbackIdSchema = z
	.string()
	.min(1)
	.max(128)
	.regex(/^[\x21-\x7e]+$/, 'printable ASCII, no spaces')

// Tabs and newlines stay. Other control characters go, and so do the
// bidirectional overrides that would make text read differently from what
// it holds.
const isShown = (char: string) => {
	const code = char.codePointAt(0) ?? 0
	if (code === 9 || code === 10) return true
	if (code < 32 || (code >= 0x7f && code < 0xa0)) return false
	return !(
		(code >= 0x202a && code <= 0x202e) ||
		(code >= 0x2066 && code <= 0x2069)
	)
}
const cutText = (max: number) =>
	z
		.string()
		.transform((text) =>
			Array.from(text).filter(isShown).slice(0, max).join('')
		)

/** One item of a project's answer, as docs/feedback-endpoint.md defines it. */
export const EndpointItemSchema = z.object({
	id: FeedbackIdSchema,
	created_at: z
		.string()
		.max(64)
		.refine((at) => !Number.isNaN(Date.parse(at)), 'a date and time')
		.transform((at) => new Date(at).toISOString()),
	kind: z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/, 'a lowercase word'),
	message: cutText(FEEDBACK_MESSAGE_MAX),
	page: cutText(FEEDBACK_PAGE_MAX).nullable().default(null),
	lang: z
		.string()
		.regex(/^[A-Za-z0-9_-]{1,35}$/, 'a language tag')
		.nullable()
		.default(null),
	user: cutText(FEEDBACK_USER_MAX).nullable().default(null),
	link: z
		.url({ protocol: /^https$/ })
		.max(2000)
		.nullable()
		.default(null),
})
export type EndpointItemType = z.infer<typeof EndpointItemSchema>

/** A project's whole answer to one request. Unknown fields are dropped. */
export const EndpointPageSchema = z.object({
	items: z.array(EndpointItemSchema).max(FEEDBACK_PAGE_LIMIT),
	next: z
		.string()
		.min(1)
		.max(512)
		.regex(/^[\x20-\x7e]+$/, 'printable ASCII')
		.nullable(),
})
export type EndpointPageType = z.infer<typeof EndpointPageSchema>

// ---------------------------------------------------------------------------
// The project's feedback source: a setting the admin keeps on the project.

/**
 * The Worker secret that holds a project's token: `FEEDBACK_TOKEN_` and the
 * key in capitals, with dashes as underscores. The Worker reads no other
 * name for that project, so one project's token never goes to another's URL.
 */
export const feedbackSecretName = (projectKey: string) =>
	`FEEDBACK_TOKEN_${projectKey.toUpperCase().replaceAll('-', '_')}`
export const FEEDBACK_SECRET_PATTERN = /^FEEDBACK_TOKEN_[A-Z0-9_]{1,40}$/

/** What the admin sends to set a project's source (PUT /api/feedback/sources/:key). */
export const FeedbackSourceInputSchema = z.object({
	url: z.string().trim().min(1).max(2000),
})

/** A project's source as the app sees it. The token itself never leaves the Worker. */
export const FeedbackSourceSchema = z.object({
	url: z.string(),
	secret: z.string(),
	token_set: z.boolean(),
})
export type FeedbackSourceType = z.infer<typeof FeedbackSourceSchema>

// ---------------------------------------------------------------------------
// What the Worker answers the app.

export const FeedbackTriageSchema = z.object({
	project: z.string(),
	feedback_id: z.string(),
	outcome: z.enum(feedbackOutcomes),
	room: z.enum(roomKeys),
	issue: z.number().int().nullable(),
	// owner/name of the repository `issue` is on; null for the project's main
	// repository.
	repo: z.string().nullable(),
	note: z.string().nullable(),
	agent: z.string(),
	at: z.string(),
})
export type FeedbackTriageType = z.infer<typeof FeedbackTriageSchema>

export const FeedbackItemSchema = z.object({
	id: z.string(),
	created_at: z.string(),
	kind: z.string(),
	message: z.string(),
	page: z.string().nullable(),
	lang: z.string().nullable(),
	user: z.string().nullable(),
	// Where the project shows the item, and where to reply from.
	link: z.string().nullable(),
	triage: FeedbackTriageSchema.nullable(),
})
export type FeedbackItemType = z.infer<typeof FeedbackItemSchema>

/** One project's section of the Feedback page. */
export const FeedbackProjectSchema = z.object({
	key: z.string(),
	name: z.string(),
	source: FeedbackSourceSchema.nullable(),
	// Why the endpoint could not be read, in the Worker's words.
	error: z.string().nullable(),
	items: z.array(FeedbackItemSchema),
	untriaged: z.number().int(),
	// The endpoint had more than one load reads; counts are at least these.
	more: z.boolean(),
})
export type FeedbackProjectType = z.infer<typeof FeedbackProjectSchema>

/** GET /api/feedback[?open=1] */
export const FeedbackListSchema = z.object({
	projects: z.array(FeedbackProjectSchema),
})
export type FeedbackListType = z.infer<typeof FeedbackListSchema>
