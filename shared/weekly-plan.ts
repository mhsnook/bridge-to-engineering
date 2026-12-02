import { z } from 'zod'
import type { CrewKey } from './crew'

// The seat that holds the weekly meeting, and the ritual whose prompt it
// follows there (README, "The weekly meeting").
export const COACH: CrewKey = 'command-1'
export const COACH_RITUAL = 'weekly-meeting'

// What the admin's first message in the meeting's thread says.
export const MEETING_OPENING = "Let's have our weekly meeting."

// An entry the coach adds to the attention log when a meeting closes.
export const LOG_ENTRY_MAX = 1500
// What the meeting's briefing quotes from the end of the log.
export const LOG_TAIL_MAX = 2000
export const MEETING_SUMMARY_MAX = 200

// `PUT /api/crew/weekly/cap`: how many milestones, and how many epics, may
// be open at once across the active projects. Null is no cap.
export const OpenWorkCapInputSchema = z.object({
	cap: z.number().int().min(1).max(20).nullable(),
})
export type OpenWorkCapInputType = z.infer<typeof OpenWorkCapInputSchema>

// ---- Dates -----------------------------------------------------------------

const DAY_MS = 86_400_000
const utc = (date: string) => Date.parse(`${date}T00:00:00Z`)

// The day `at` falls on in `timezone`, as YYYY-MM-DD. A time zone the
// runtime does not know reads as UTC.
export function localDate(at: string | Date, timezone: string) {
	const when = typeof at === 'string' ? new Date(at) : at
	try {
		return new Intl.DateTimeFormat('en-CA', {
			timeZone: timezone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
		}).format(when)
	} catch {
		return when.toISOString().slice(0, 10)
	}
}

// "Monday 30 November 2026"
export function dayName(date: string) {
	const day = new Date(utc(date))
	const part = (options: Intl.DateTimeFormatOptions) =>
		day.toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' })
	return `${part({ weekday: 'long' })} ${part({ day: 'numeric', month: 'long', year: 'numeric' })}`
}

// The ISO 8601 week of a YYYY-MM-DD date, with the year it belongs to,
// which differs from the date's around New Year.
export function isoWeek(date: string) {
	const day = new Date(utc(date))
	const weekday = (day.getUTCDay() + 6) % 7
	// The week's Thursday decides its year.
	const thursday = new Date(day.getTime() + (3 - weekday) * DAY_MS)
	const year = thursday.getUTCFullYear()
	const firstThursday = new Date(Date.UTC(year, 0, 4))
	const firstWeekday = (firstThursday.getUTCDay() + 6) % 7
	const weekOne = firstThursday.getTime() - firstWeekday * DAY_MS
	return {
		year,
		week: Math.floor((thursday.getTime() - weekOne) / (7 * DAY_MS)) + 1,
	}
}

// "Monday 30 November 2026, ISO week 49"
export function dateLine(date: string) {
	const { week, year } = isoWeek(date)
	const sameYear = year === Number(date.slice(0, 4))
	return `${dayName(date)}, ISO week ${week}${sameYear ? '' : ` of ${year}`}`
}
