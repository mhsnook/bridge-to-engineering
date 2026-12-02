import type { CrewKey, WeeklyType } from '../../shared/crew'
import type { StatusLineType, WaitingBriefType } from '../../shared/weekly'
import type { Sql } from './paintings'

// The brief is due in the hour that is Sunday 04:00 in the admin's time
// zone, once a week. Cloudflare crons run in UTC, so an hourly cron asks this
// instead of naming the hour, and daylight saving needs no handling here.
export function briefDue(now: Date, weekly: WeeklyType) {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: weekly.timezone,
		weekday: 'short',
		hour: 'numeric',
		hourCycle: 'h23',
	}).formatToParts(now)
	const weekday = parts.find((part) => part.type === 'weekday')?.value
	const hour = Number(parts.find((part) => part.type === 'hour')?.value)
	if (weekday !== 'Sun' || hour !== 4) return false
	return (
		!weekly.briefAt ||
		now.getTime() - Date.parse(weekly.briefAt) > 24 * 3_600_000
	)
}

// ---- What the room keeps for the weekly cycle --------------------------------

export function readStatusLines(sql: Sql): Map<CrewKey, StatusLineType> {
	return new Map(
		sql<{ agent: CrewKey; text: string; at: string }>`
			select agent, text, at from status_line`.map((row) => [
			row.agent,
			{ text: row.text, at: row.at },
		])
	)
}

export function writeStatusLine(
	sql: Sql,
	agent: CrewKey,
	text: string,
	at: string
) {
	sql`
		insert into status_line (agent, text, at) values (${agent}, ${text}, ${at})
		on conflict (agent) do update set text = excluded.text, at = excluded.at`
}

// The briefs and pre-meeting reports still waiting on the admin, oldest
// first.
export const waitingBriefs = (sql: Sql): Array<WaitingBriefType> =>
	sql<WaitingBriefType>`
		select id, at from message
		where card is not null and answer is null
			and json_extract(card, '$.kind') in ('brief', 'report')
		order by at, id`

// Answers every brief and report older than `before` that still waits on
// the admin, and returns their ids. A newer brief retires them with
// RETIRED; the admin's dismissal of a newer one dismisses them.
export function answerOlderBriefs(
	sql: Sql,
	before: string,
	answer: { actionId: string; label: string; by: string; at: string }
) {
	return sql<{ id: string }>`
		update message set answer = ${JSON.stringify(answer)}
		where card is not null and answer is null
			and json_extract(card, '$.kind') in ('brief', 'report')
			and at < ${before}
		returning id`.map((row) => row.id)
}

// The projects command-2 has reported on for the brief written at
// `briefAt`, and whether it filed a report before reports were per project.
export function reportedProjects(sql: Sql, briefAt: string) {
	return {
		projects: new Set(
			sql<{ project: string }>`
				select project from meeting_project_report
				where brief_at = ${briefAt}`.map((row) => row.project)
		),
		whole:
			sql`select 1 from meeting_report where brief_at = ${briefAt}`.length > 0,
	}
}

export function recordProjectReport(
	sql: Sql,
	briefAt: string,
	project: string,
	messageId: string
) {
	sql`
		insert or replace into meeting_project_report (brief_at, project, message_id)
		values (${briefAt}, ${project}, ${messageId})`
}
