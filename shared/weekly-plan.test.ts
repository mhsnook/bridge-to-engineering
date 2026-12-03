import { describe, expect, it } from 'vitest'
import {
	dateLine,
	isoWeek,
	localDate,
	OpenWorkCapInputSchema,
} from './weekly-plan'

describe('dates', () => {
	it("reads the day in the admin's time zone", () => {
		expect(localDate('2026-12-07T03:00:00Z', 'America/New_York')).toBe(
			'2026-12-06'
		)
		expect(localDate('2026-12-07T03:00:00Z', 'Asia/Kolkata')).toBe('2026-12-07')
		expect(localDate('2026-12-07T03:00:00Z', 'Not/AZone')).toBe('2026-12-07')
	})

	it('numbers ISO weeks, with the year a week belongs to', () => {
		expect(isoWeek('2026-11-30')).toEqual({ year: 2026, week: 49 })
		expect(isoWeek('2026-12-06')).toEqual({ year: 2026, week: 49 })
		expect(isoWeek('2026-12-07')).toEqual({ year: 2026, week: 50 })
		expect(isoWeek('2027-01-01')).toEqual({ year: 2026, week: 53 })
		expect(isoWeek('2027-01-04')).toEqual({ year: 2027, week: 1 })
		expect(isoWeek('2025-12-29')).toEqual({ year: 2026, week: 1 })
	})

	it('states the day plainly', () => {
		expect(dateLine('2026-11-30')).toBe('Monday 30 November 2026, ISO week 49')
		expect(dateLine('2027-01-01')).toBe(
			'Friday 1 January 2027, ISO week 53 of 2026'
		)
	})
})

describe('OpenWorkCapInputSchema', () => {
	it('takes a cap from 1 to 20, or none', () => {
		expect(OpenWorkCapInputSchema.safeParse({ cap: 3 }).success).toBe(true)
		expect(OpenWorkCapInputSchema.safeParse({ cap: null }).success).toBe(true)
		expect(OpenWorkCapInputSchema.safeParse({ cap: 0 }).success).toBe(false)
		expect(OpenWorkCapInputSchema.safeParse({ cap: 21 }).success).toBe(false)
	})
})
