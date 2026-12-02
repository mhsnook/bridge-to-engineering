import * as v from 'valibot'
import { describe, expect, it } from 'vitest'
import {
	verifyOrigin,
	VerifyPlanSchema,
	VERIFY_STEPS_MAX,
} from '../../shared/verify'
import {
	blockedReason,
	checkPlan,
	looksLikeSignIn,
	onOrigin,
	visitUrl,
} from './plan'
import { PlanInput } from './plan-input'

const origin = 'https://sunlo.app'
const plan = (steps: Array<unknown>) => ({
	goal: 'The review screen asks once',
	frame: 'phone',
	steps,
})

describe('verifyOrigin', () => {
	it("takes an https project URL's origin", () => {
		expect(verifyOrigin('https://Sunlo.app/learn?x=1')).toBe(origin)
	})

	it('refuses http, credentials, and no URL at all', () => {
		expect(verifyOrigin('http://sunlo.app')).toBeNull()
		expect(verifyOrigin('https://me:pw@sunlo.app')).toBeNull()
		expect(verifyOrigin(null)).toBeNull()
		expect(verifyOrigin('not a url')).toBeNull()
	})

	it('takes http on localhost only in a dev build', () => {
		expect(verifyOrigin('http://localhost:5174')).toBeNull()
		expect(verifyOrigin('http://localhost:5174', true)).toBe(
			'http://localhost:5174'
		)
		expect(verifyOrigin('http://10.0.0.1', true)).toBeNull()
	})
})

describe('visitUrl', () => {
	it('resolves a path on the origin', () => {
		expect(visitUrl('/learn', origin)).toBe('https://sunlo.app/learn')
		expect(visitUrl('/a/../b?c#d', origin)).toBe('https://sunlo.app/b?c#d')
	})

	it('takes a whole URL on the same origin', () => {
		expect(visitUrl('https://sunlo.app/x', origin)).toBe('https://sunlo.app/x')
	})

	it('refuses anything that leaves the origin', () => {
		for (const to of [
			'//evil.example/x',
			'/\\evil.example',
			'https://evil.example/',
			'https://sunlo.app.evil.example/',
			'http://sunlo.app/',
			'https://sunlo.app:8443/',
			'https://user@sunlo.app/',
			'javascript:alert(1)',
			'data:text/html,hi',
			'file:///etc/passwd',
			'learn',
		]) {
			expect(visitUrl(to, origin), to).toBeNull()
		}
	})
})

describe('checkPlan', () => {
	it('keeps a plan that stays on the origin', () => {
		const checked = checkPlan(
			plan([
				{ kind: 'visit', to: '/learn' },
				{ kind: 'expect_text', text: 'Ask once' },
				{ kind: 'click', target: { by: 'text', value: 'Start' } },
				{ kind: 'screenshot' },
			]),
			origin
		)
		expect(checked.ok).toBe(true)
	})

	it('refuses a visit off the origin, naming the step', () => {
		const checked = checkPlan(
			plan([
				{ kind: 'visit', to: '/learn' },
				{ kind: 'visit', to: 'https://evil.example/' },
			]),
			origin
		)
		expect(checked.ok).toBe(false)
		expect(!checked.ok && checked.error).toContain(
			'Step 2 visits https://evil.example/'
		)
	})

	it('refuses a plan that does not start with a visit, or runs too long', () => {
		expect(checkPlan(plan([{ kind: 'screenshot' }]), origin).ok).toBe(false)
		const long = Array.from({ length: VERIFY_STEPS_MAX + 1 }, () => ({
			kind: 'visit',
			to: '/',
		}))
		expect(checkPlan(plan(long), origin).ok).toBe(false)
		expect(checkPlan(plan([{ kind: 'eval', code: '1' }]), origin).ok).toBe(
			false
		)
	})
})

describe('sign-in walls', () => {
	it('names a sign-in page as the reason the browser stopped', () => {
		expect(looksLikeSignIn('https://team.cloudflareaccess.com/cdn-cgi')).toBe(
			true
		)
		expect(looksLikeSignIn('https://sunlo.app/login?next=/learn')).toBe(true)
		expect(looksLikeSignIn('https://sunlo.app/learn/authoring')).toBe(false)
		expect(
			blockedReason('https://team.cloudflareaccess.com/x', origin)
		).toMatch(/sign-in wall/)
		expect(blockedReason('https://elsewhere.example/', origin)).toMatch(
			/off https:\/\/sunlo.app/
		)
	})

	it('treats only the exact origin as on it', () => {
		expect(onOrigin('https://sunlo.app/x', origin)).toBe(true)
		expect(onOrigin('https://www.sunlo.app/x', origin)).toBe(false)
	})
})

describe("the tool's plan schema", () => {
	const samples = [
		plan([{ kind: 'visit', to: '/learn' }]),
		plan([
			{ kind: 'visit', to: '/' },
			{
				kind: 'type',
				target: { by: 'testId', value: 'q' },
				text: 'hola',
				submit: true,
			},
			{ kind: 'expect_text', text: 'hola', absent: true },
			{ kind: 'screenshot', label: 'After search' },
		]),
		plan([]),
		plan([{ kind: 'visit', to: '' }]),
		plan([{ kind: 'click', target: { by: 'xpath', value: '//a' } }]),
		{ ...plan([{ kind: 'visit', to: '/' }]), frame: 'tablet' },
		plan(
			Array.from({ length: VERIFY_STEPS_MAX + 1 }, () => ({
				kind: 'visit',
				to: '/',
			}))
		),
	]

	it('takes what the room takes, apart from the first step', () => {
		for (const sample of samples) {
			const room = VerifyPlanSchema.safeParse(sample).success
			const tool = v.safeParse(PlanInput, sample).success
			expect(tool, JSON.stringify(sample)).toBe(room)
		}
	})
})
