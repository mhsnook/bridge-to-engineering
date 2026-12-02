import {
	VerifyPlanSchema,
	type VerifyPlanType,
	type VerifyStepType,
} from '../../shared/verify'

// A plan is written by a model that has read a pull request's title and
// body, which anyone can write on a public repository. The allowlist here
// is what keeps the browser on the project's own site: the room checks a
// plan with it before keeping it, and the executor checks every navigation.

// The one origin a project's plans may visit: its URL's, over https. `dev`
// also allows http on localhost, so the executor can be tried against the
// dev server; only a dev build passes it.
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

// True for a URL on `origin`, with no credentials in it.
export function onOrigin(url: string, origin: string) {
	if (!URL.canParse(url)) return false
	const parsed = new URL(url)
	return parsed.origin === origin && !parsed.username && !parsed.password
}

// Where a visit step goes: a path on the origin, or a whole URL on it. Null
// for anything else, such as "//elsewhere.example" or another host.
export function visitUrl(to: string, origin: string): string | null {
	const target = to.trim()
	if (target.startsWith('/')) {
		// "//host" and "/\host" are read as another host.
		if (/^\/[/\\]/.test(target)) return null
		const url = new URL(target, origin)
		return onOrigin(url.href, origin) ? url.href : null
	}
	return onOrigin(target, origin) ? new URL(target).href : null
}

export type PlanCheck =
	| { ok: true; plan: VerifyPlanType }
	| { ok: false; error: string }

// A plan the room can keep: it parses, and every visit stays on `origin`.
export function checkPlan(input: unknown, origin: string): PlanCheck {
	const parsed = VerifyPlanSchema.safeParse(input)
	if (!parsed.success) {
		return {
			ok: false,
			error: parsed.error.issues
				.map((issue) => `${issue.path.join('.') || 'plan'}: ${issue.message}`)
				.join('; '),
		}
	}
	const off = parsed.data.steps.findIndex(
		(step) => step.kind === 'visit' && !visitUrl(step.to, origin)
	)
	if (off >= 0) {
		const step = parsed.data.steps[off] as Extract<
			VerifyStepType,
			{ kind: 'visit' }
		>
		return {
			ok: false,
			error: `Step ${off + 1} visits ${step.to}, which is not on ${origin}. Give a path such as /learn, or a URL on ${origin}.`,
		}
	}
	return { ok: true, plan: parsed.data }
}

// A navigation the browser was kept from, as a reason a person can act on.
// A sign-in page on another host, such as Cloudflare Access, is the usual
// one, since the browser is signed out.
export function blockedReason(url: string, origin: string) {
	return looksLikeSignIn(url)
		? `Hit a sign-in wall at ${hostOf(url)}: the browser is signed out, so it cannot check a page behind sign-in.`
		: `The page went to ${hostOf(url)}, which is off ${origin}, so the browser stopped there.`
}

const SIGN_IN_PATH = /\/(sign[-_]?in|log[-_]?in|auth|sso|oauth2?)(\/|$|\?)/i
const SIGN_IN_HOST = /(^|\.)(cloudflareaccess\.com|accounts\.google\.com)$/i

export function looksLikeSignIn(url: string) {
	if (!URL.canParse(url)) return false
	const parsed = new URL(url)
	return (
		SIGN_IN_HOST.test(parsed.hostname) ||
		SIGN_IN_PATH.test(parsed.pathname + (parsed.search ? '?' : ''))
	)
}

const hostOf = (url: string) =>
	URL.canParse(url) ? new URL(url).host : 'another address'
