import { z } from 'zod'
import type { CrewKey } from './crew'

// The seat that holds the morning check-in (README, "The morning
// check-in"), and the ritual whose prompt it follows.
export const COACH: CrewKey = 'command-1'
export const COACH_RITUAL = 'morning-check-in'

// What the admin writes for the first message of a check-in started from
// the button.
export const CHECKIN_OPENING = 'Morning check-in.'

// An entry the coach adds to the attention log in one check-in.
export const LOG_ENTRY_MAX = 1500
// What a check-in's briefing quotes from the end of the log.
export const LOG_TAIL_MAX = 2000
export const CHECKIN_SUMMARY_MAX = 200

const isoDate = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}$/, 'A date is YYYY-MM-DD')
	.refine(
		(date) => {
			const at = Date.parse(`${date}T00:00:00Z`)
			return !Number.isNaN(at) && new Date(at).toISOString().startsWith(date)
		},
		{ message: 'Not a real date' }
	)

export const sprintKinds = ['work', 'break'] as const
export const SprintBlockSchema = z.object({
	kind: z.enum(sprintKinds),
	weeks: z.number().int().min(1).max(13),
})
export type SprintBlockType = z.infer<typeof SprintBlockSchema>

// The admin's rhythm of work and break weeks: the blocks repeat from
// `anchor`, the first day of the first block.
export const SprintCalendarSchema = z.object({
	anchor: isoDate,
	blocks: z.array(SprintBlockSchema).min(1).max(12),
})
export type SprintCalendarType = z.infer<typeof SprintCalendarSchema>

// The admin's settings for the check-in. Null is unset: with no calendar
// the check-in says nothing about sprints, and with no cap it counts open
// milestones and epics without arguing for fewer.
export const CheckinSettingsInputSchema = z.object({
	calendar: SprintCalendarSchema.nullable(),
	cap: z.number().int().min(1).max(20).nullable(),
})
export type CheckinSettingsInputType = z.infer<
	typeof CheckinSettingsInputSchema
>

// `GET` and `PUT /api/crew/checkin`.
export const CheckinSettingsSchema = CheckinSettingsInputSchema.extend({
	updatedAt: z.string().nullable(),
})
export type CheckinSettingsType = z.infer<typeof CheckinSettingsSchema>

// ---- The calendar as text --------------------------------------------------

const blockPattern =
	/^(?:(work|sprint|break)\s+(\d+)|(\d+)\s*(?:weeks?\s+(?:of\s+)?)?(work|sprint|break))$/i

// "break 2, work 3, break 1" (or "2 break, 3 sprint") as blocks, or why
// not.
export function parsePattern(
	text: string
): { ok: true; blocks: Array<SprintBlockType> } | { ok: false; error: string } {
	const parts = text
		.split(/[,;\n]+/)
		.map((part) => part.trim())
		.filter(Boolean)
	if (!parts.length) return { ok: false, error: 'Write at least one block' }
	const blocks: Array<SprintBlockType> = []
	for (const part of parts) {
		const match = blockPattern.exec(part)
		if (!match) {
			return {
				ok: false,
				error: `"${part}" is not a block: write "work 3" or "break 1"`,
			}
		}
		const word = (match[1] ?? match[4]).toLowerCase()
		const parsed = SprintBlockSchema.safeParse({
			kind: word === 'break' ? 'break' : 'work',
			weeks: Number(match[2] ?? match[3]),
		})
		if (!parsed.success) {
			return { ok: false, error: `"${part}": a block is 1 to 13 weeks` }
		}
		blocks.push(parsed.data)
	}
	return { ok: true, blocks }
}

export const patternText = (blocks: Array<SprintBlockType>) =>
	blocks.map((block) => `${block.kind} ${block.weeks}`).join(', ')

// ---- Where a day falls ----------------------------------------------------

const DAY_MS = 86_400_000
const utc = (date: string) => Date.parse(`${date}T00:00:00Z`)
export const addDays = (date: string, days: number) =>
	new Date(utc(date) + days * DAY_MS).toISOString().slice(0, 10)
const daysBetween = (from: string, to: string) =>
	Math.round((utc(to) - utc(from)) / DAY_MS)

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

// The Monday of the week `date` is in.
export const weekStart = (date: string) =>
	addDays(date, -((new Date(utc(date)).getUTCDay() + 6) % 7))

// "Monday 30 November"
export const dayName = (date: string) =>
	new Date(utc(date)).toLocaleDateString('en-GB', {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		timeZone: 'UTC',
	})

export type SprintPositionType =
	| { before: true; starts: string }
	| {
			before: false
			kind: SprintBlockType['kind']
			weeks: number
			// 1-based.
			week: number
			start: string
			// The first day after the block.
			end: string
			next: SprintBlockType
	  }

export function sprintPosition(
	calendar: SprintCalendarType,
	today: string
): SprintPositionType {
	const days = daysBetween(calendar.anchor, today)
	if (days < 0) return { before: true, starts: calendar.anchor }
	const cycle = calendar.blocks.reduce((sum, block) => sum + block.weeks, 0) * 7
	let into = days % cycle
	let start = addDays(today, -into)
	for (const [index, block] of calendar.blocks.entries()) {
		const length = block.weeks * 7
		if (into < length) {
			return {
				before: false,
				kind: block.kind,
				weeks: block.weeks,
				week: Math.floor(into / 7) + 1,
				start,
				end: addDays(start, length),
				next: calendar.blocks[(index + 1) % calendar.blocks.length],
			}
		}
		into -= length
		start = addDays(start, length)
	}
	throw new Error('unreachable: a day always falls in a block')
}

const span = (block: SprintBlockType) =>
	block.kind === 'work'
		? `a ${block.weeks}-week sprint`
		: `a ${block.weeks}-week break`

// One line on where `today` is in the admin's rhythm.
export function positionText(position: SprintPositionType) {
	if (position.before) {
		return `The sprint calendar starts on ${dayName(position.starts)}.`
	}
	const { kind, week, weeks } = position
	const last = dayName(addDays(position.end, -1))
	const head = `Week ${week} of ${span(position)}, to ${last}; ${span(position.next)} starts on ${dayName(position.end)}.`
	if (kind === 'break') return `${head} This is a break.`
	if (week === 1) return `${head} This is the sprint's first week.`
	if (week === weeks) return `${head} This is the sprint's last week.`
	return head
}
