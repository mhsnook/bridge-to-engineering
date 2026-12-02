import { z } from 'zod'
import { GithubRepoSchema, MessageImageSchema, type CrewKey } from './crew'

// Checking a merged pull request on production, in a browser. The room
// offers each merged commit that goes live to VERIFY_AGENT, which writes a
// plan (VerifyPlanSchema) or skips it with a reason; an executor
// (worker/verify/executor.ts) walks the plan and the room keeps the result.

// The seat that decides whether and what to check: it keeps the plan and
// knows what a change was for.
export const VERIFY_AGENT: CrewKey = 'product-1'

// The author of the card a failed check posts in its project's room: not a
// crew member, so it wakes nobody.
export const VERIFY_AUTHOR = 'verify'

export const VERIFY_STEPS_MAX = 12
export const VERIFICATIONS_PER_HOUR = 6
export const VERIFY_STEP_MS = 15_000
export const VERIFY_RUN_MS = 120_000
// An offer no one decided on in this many days is skipped.
export const VERIFY_OFFER_DAYS = 3
// The briefing lists at most this many offers and this many outcomes.
export const VERIFY_BRIEFING_MAX = 5

export const VERIFY_FRAMES = ['phone', 'desktop'] as const

const Text = (max: number) => z.string().trim().min(1).max(max)

// How a step finds an element: by its visible text, its data-testid, or a
// CSS selector.
export const VerifyTargetSchema = z.object({
	by: z.enum(['text', 'testId', 'css']),
	value: Text(200),
})
export type VerifyTargetType = z.infer<typeof VerifyTargetSchema>

// One step of a plan. `visit.to` is a path on the project's URL ("/learn")
// or a whole https URL on the same origin; anything else is refused before
// the plan is kept, and again by the executor.
export const VerifyStepSchema = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('visit'), to: Text(500) }),
	z.object({
		kind: z.literal('expect_text'),
		text: Text(200),
		// True to expect the text not to be on the page.
		absent: z.boolean().optional(),
	}),
	z.object({ kind: z.literal('click'), target: VerifyTargetSchema }),
	z.object({
		kind: z.literal('type'),
		target: VerifyTargetSchema,
		text: z.string().max(200),
		// Press Enter after typing.
		submit: z.boolean().optional(),
	}),
	z.object({ kind: z.literal('screenshot'), label: Text(80).optional() }),
])
export type VerifyStepType = z.infer<typeof VerifyStepSchema>

export const VerifyPlanSchema = z.object({
	// What the plan checks, in one line.
	goal: Text(200),
	frame: z.enum(VERIFY_FRAMES),
	steps: z
		.array(VerifyStepSchema)
		.min(1)
		.max(VERIFY_STEPS_MAX)
		.refine((steps) => steps[0]?.kind === 'visit', {
			message: 'The first step must be a visit',
		}),
})
export type VerifyPlanType = z.infer<typeof VerifyPlanSchema>

// What one step did. `image` is a screenshot in the room's image store:
// each screenshot step's, and the page as it was when a step failed.
export const VerifyStepResultSchema = z.object({
	status: z.enum(['passed', 'failed', 'skipped']),
	detail: z.string().nullable(),
	image: MessageImageSchema.nullable(),
	ms: z.number(),
})
export type VerifyStepResultType = z.infer<typeof VerifyStepResultSchema>

// offered: the commit went live and VERIFY_AGENT has not decided yet.
// proposed: it wrote a plan, which waits for the browser. skipped: it
// decided the change is not worth checking, with `reason`, or no one
// decided in VERIFY_OFFER_DAYS.
export const VERIFY_STATES = [
	'offered',
	'proposed',
	'running',
	'passed',
	'failed',
	'skipped',
] as const
export type VerifyStateType = (typeof VERIFY_STATES)[number]

// The one origin a project's plans may visit: its URL's, over https. `dev`
// also allows http on localhost, so the executor can be tried against the
// dev server; only a dev build passes it. A visit's path
// is from the origin's root, whatever path the project's URL has.
export function verifyOrigin(
	projectUrl: string | null,
	dev = false
): string | null {
	if (!projectUrl || !URL.canParse(projectUrl)) return null
	const url = new URL(projectUrl)
	if (url.username || url.password) return null
	if (url.protocol === 'https:') return url.origin
	const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
	return dev && url.protocol === 'http:' && local ? url.origin : null
}

export const isVerifyActive = (state: VerifyStateType) =>
	state === 'offered' || state === 'proposed' || state === 'running'

// One check of one merged pull request, as GET /api/crew/verifications
// sends it. A pull request can have several; the newest is its outcome.
export const VerificationSchema = GithubRepoSchema.extend({
	id: z.number(),
	number: z.number().int(),
	// The merge commit on main.
	sha: z.string(),
	// The pull request's title: anyone's text on a public repository.
	title: z.string(),
	url: z.string(),
	state: z.enum(VERIFY_STATES),
	// Why it was skipped, or what failed, in one line.
	reason: z.string().nullable(),
	plan: VerifyPlanSchema.nullable(),
	results: z.array(VerifyStepResultSchema).nullable(),
	// The agent that wrote the plan or skipped it; null while offered.
	by: z.string().nullable(),
	// The admin who asked for it from the pull request's line.
	requestedBy: z.string().nullable(),
	offeredAt: z.string(),
	decidedAt: z.string().nullable(),
	startedAt: z.string().nullable(),
	finishedAt: z.string().nullable(),
	// The card the room posted in the project's room for a failure.
	reportId: z.string().nullable(),
})
export type VerificationType = z.infer<typeof VerificationSchema>

// POST /api/crew/verifications: the admin's "Verify this" on a merged pull
// request's line.
export const VerifyRequestSchema = GithubRepoSchema.extend({
	number: z.number().int().positive(),
})
export type VerifyRequestType = z.infer<typeof VerifyRequestSchema>

export const VerificationsSchema = z.array(VerificationSchema)

const targetText = (target: VerifyTargetType) =>
	target.by === 'text'
		? `"${target.value}"`
		: target.by === 'testId'
			? `test id ${target.value}`
			: target.value

// One step in words, for the report and the briefing.
export function verifyStepText(step: VerifyStepType) {
	switch (step.kind) {
		case 'visit':
			return `Go to ${step.to}`
		case 'expect_text':
			return step.absent ? `Expect no "${step.text}"` : `Expect "${step.text}"`
		case 'click':
			return `Click ${targetText(step.target)}`
		case 'type':
			return `Type "${step.text}" into ${targetText(step.target)}${step.submit ? ', then Enter' : ''}`
		case 'screenshot':
			return step.label ? `Screenshot: ${step.label}` : 'Screenshot'
	}
}
