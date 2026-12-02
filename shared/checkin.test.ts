import { describe, expect, it } from 'vitest'
import {
	CheckinSettingsInputSchema,
	localDate,
	parsePattern,
	patternText,
	positionText,
	sprintPosition,
	weekStart,
	type SprintCalendarType,
} from './checkin'

// A quarter that opens with a two-week break, then three weeks of sprint
// and one of break, twice, then a last three-week sprint.
const quarter: SprintCalendarType = {
	anchor: '2026-10-05',
	blocks: [
		{ kind: 'break', weeks: 2 },
		{ kind: 'work', weeks: 3 },
		{ kind: 'break', weeks: 1 },
		{ kind: 'work', weeks: 3 },
		{ kind: 'break', weeks: 1 },
		{ kind: 'work', weeks: 3 },
	],
}

describe('parsePattern', () => {
	it('reads blocks in either order, with sprint as work', () => {
		expect(
			parsePattern('break 2, 3 sprint; 1 week break\n3 weeks of work')
		).toEqual({
			ok: true,
			blocks: [
				{ kind: 'break', weeks: 2 },
				{ kind: 'work', weeks: 3 },
				{ kind: 'break', weeks: 1 },
				{ kind: 'work', weeks: 3 },
			],
		})
	})

	it('says which part it cannot read', () => {
		expect(parsePattern('work 3, holiday 2')).toEqual({
			ok: false,
			error: '"holiday 2" is not a block: write "work 3" or "break 1"',
		})
		expect(parsePattern('work 0').ok).toBe(false)
		expect(parsePattern('  ').ok).toBe(false)
	})

	it('writes the blocks back the way it reads them', () => {
		expect(patternText(quarter.blocks)).toBe(
			'break 2, work 3, break 1, work 3, break 1, work 3'
		)
		expect(parsePattern(patternText(quarter.blocks))).toEqual({
			ok: true,
			blocks: quarter.blocks,
		})
	})
})

describe('sprintPosition', () => {
	it('finds the block and the week, and what comes next', () => {
		expect(sprintPosition(quarter, '2026-10-26')).toEqual({
			before: false,
			kind: 'work',
			weeks: 3,
			week: 2,
			start: '2026-10-19',
			end: '2026-11-09',
			next: { kind: 'break', weeks: 1 },
		})
	})

	it('repeats the cycle after its last block', () => {
		// 13 weeks after the anchor is the next quarter's first break.
		const next = sprintPosition(quarter, '2027-01-04')
		expect(next).toMatchObject({ kind: 'break', week: 1, start: '2027-01-04' })
		const last = sprintPosition(quarter, '2027-01-03')
		expect(last).toMatchObject({
			kind: 'work',
			week: 3,
			end: '2027-01-04',
			next: { kind: 'break', weeks: 2 },
		})
	})

	it('says when the calendar starts, before it does', () => {
		expect(sprintPosition(quarter, '2026-10-01')).toEqual({
			before: true,
			starts: '2026-10-05',
		})
	})
})

describe('positionText', () => {
	it('says the week, the end and what follows', () => {
		expect(positionText(sprintPosition(quarter, '2026-10-26'))).toBe(
			'Week 2 of a 3-week sprint, to Sunday 8 November; a 1-week break starts on Monday 9 November.'
		)
	})

	it("marks a sprint's first and last weeks, and a break", () => {
		expect(positionText(sprintPosition(quarter, '2026-10-19'))).toMatch(
			/This is the sprint's first week\.$/
		)
		expect(positionText(sprintPosition(quarter, '2026-11-02'))).toMatch(
			/This is the sprint's last week\.$/
		)
		expect(positionText(sprintPosition(quarter, '2026-11-10'))).toBe(
			'Week 1 of a 1-week break, to Sunday 15 November; a 3-week sprint starts on Monday 16 November. This is a break.'
		)
	})

	it('names the first day before the calendar starts', () => {
		expect(positionText(sprintPosition(quarter, '2026-09-30'))).toBe(
			'The sprint calendar starts on Monday 5 October.'
		)
	})
})

describe('dates', () => {
	it("reads the day in the admin's time zone", () => {
		expect(localDate('2026-12-07T03:00:00Z', 'America/New_York')).toBe(
			'2026-12-06'
		)
		expect(localDate('2026-12-07T03:00:00Z', 'Asia/Kolkata')).toBe('2026-12-07')
		expect(localDate('2026-12-07T03:00:00Z', 'Not/AZone')).toBe('2026-12-07')
	})

	it('finds the Monday of a week', () => {
		expect(weekStart('2026-12-02')).toBe('2026-11-30')
		expect(weekStart('2026-11-30')).toBe('2026-11-30')
		expect(weekStart('2026-12-06')).toBe('2026-11-30')
	})
})

describe('CheckinSettingsInputSchema', () => {
	it('refuses a date that is not one, and a cap of nought', () => {
		expect(
			CheckinSettingsInputSchema.safeParse({
				calendar: {
					anchor: '2026-02-30x',
					blocks: [{ kind: 'work', weeks: 3 }],
				},
				cap: null,
			}).success
		).toBe(false)
		expect(
			CheckinSettingsInputSchema.safeParse({ calendar: null, cap: 0 }).success
		).toBe(false)
		expect(
			CheckinSettingsInputSchema.safeParse({
				calendar: {
					anchor: '2026-02-30',
					blocks: [{ kind: 'work', weeks: 3 }],
				},
				cap: null,
			}).success
		).toBe(false)
		expect(
			CheckinSettingsInputSchema.safeParse({ calendar: null, cap: null })
				.success
		).toBe(true)
	})
})
