import { describe, expect, it } from 'vitest'
import { conversationShownIn, isWorkingIn } from './crew'

const working = (...conversations: Array<string>) => ({
	state: 'working',
	since: '2026-12-02T11:00:00.000Z',
	in: conversations,
})
const ownRoom = conversationShownIn(null)
const sunlo = conversationShownIn('project:sunlo')
const ready = conversationShownIn('ready')

describe('isWorkingIn', () => {
	it("shows a shared room's run in that room only, not in the agent's own", () => {
		const status = working('shared:project:sunlo')
		expect(isWorkingIn(status, sunlo)).toBe(true)
		expect(isWorkingIn(status, ownRoom)).toBe(false)
		expect(isWorkingIn(status, ready)).toBe(false)
	})

	it("shows a run in the agent's own room or a side-thread in its own room only", () => {
		for (const status of [working('memory'), working('thread:abc')]) {
			expect(isWorkingIn(status, ownRoom)).toBe(true)
			expect(isWorkingIn(status, sunlo)).toBe(false)
		}
	})

	it('shows each of several running conversations where it belongs', () => {
		const status = working('memory', 'shared:ready')
		expect(isWorkingIn(status, ownRoom)).toBe(true)
		expect(isWorkingIn(status, ready)).toBe(true)
		expect(isWorkingIn(status, sunlo)).toBe(false)
	})

	it('shows a status from before conversations everywhere, and idle nowhere', () => {
		const old = { state: 'working', since: '2026-12-02T11:00:00.000Z' }
		expect(isWorkingIn(old, ownRoom)).toBe(true)
		expect(isWorkingIn(old, sunlo)).toBe(true)
		expect(isWorkingIn({ state: 'idle' }, ownRoom)).toBe(false)
		expect(isWorkingIn(undefined, ownRoom)).toBe(false)
	})
})
