import type { FeedbackOutcome, FeedbackTriageType } from '../../shared/feedback'
import type { RoomKey } from '../../shared/crew'
import type { FeedbackSourceRow } from '../feedback'
import type { Sql } from './paintings'

// The room's feedback tables: each project's source, which items were
// handed to a triage run, and the crew's triage. No feedback text is kept
// here; the room holds ids, outcomes and the source's settings.

const columnsOf = (sql: Sql, table: string) =>
	new Set(
		sql<{ name: string }>`
			select name from pragma_table_info(${table})`.map((column) => column.name)
	)

const tableExists = (sql: Sql, name: string) =>
	sql`select 1 from sqlite_master where type = 'table' and name = ${name}`
		.length > 0

/**
 * A migration: feedback_triage and feedback_offer were keyed by the id of a
 * row in one app's database. Their rows become `project`'s. Run it inside a
 * transaction. A start that stopped half way can leave an `_unscoped` table:
 * beside a table that is already scoped it still holds the rows, so they are
 * copied over; beside one that is not, it is a stray and goes.
 */
export function scopeFeedbackByProject(sql: Sql, project: string) {
	if (!columnsOf(sql, 'feedback_triage').has('project')) {
		sql`drop table if exists feedback_triage_unscoped`
		sql`alter table feedback_triage rename to feedback_triage_unscoped`
		sql`
			create table feedback_triage (
				project text not null,
				feedback_id text not null,
				outcome text not null,
				room text not null,
				issue integer,
				repo text,
				note text,
				agent text not null,
				at text not null,
				primary key (project, feedback_id)
			)`
	}
	if (tableExists(sql, 'feedback_triage_unscoped')) {
		sql`
			insert or ignore into feedback_triage
				(project, feedback_id, outcome, room, issue, note, agent, at)
			select ${project}, feedback_id, outcome, room, issue, note, agent, at
			from feedback_triage_unscoped`
		sql`drop table feedback_triage_unscoped`
	}
	if (!columnsOf(sql, 'feedback_offer').has('project')) {
		sql`drop table if exists feedback_offer_unscoped`
		sql`alter table feedback_offer rename to feedback_offer_unscoped`
		sql`
			create table feedback_offer (
				project text not null,
				feedback_id text not null,
				at text not null,
				primary key (project, feedback_id)
			)`
	}
	if (tableExists(sql, 'feedback_offer_unscoped')) {
		sql`
			insert or ignore into feedback_offer (project, feedback_id, at)
			select ${project}, feedback_id, at from feedback_offer_unscoped`
		sql`drop table feedback_offer_unscoped`
	}
}

export const feedbackSources = (sql: Sql) =>
	sql<FeedbackSourceRow>`
		select project, url, secret, settled_cursor from feedback_source`

/** Sets a project's source. A new URL reads from the start again. */
export function saveFeedbackSource(
	sql: Sql,
	source: { project: string; url: string; secret: string },
	at: string
) {
	sql`
		insert into feedback_source (project, url, secret, settled_cursor, updated_at)
		values (${source.project}, ${source.url}, ${source.secret}, null, ${at})
		on conflict (project) do update set
			settled_cursor = case when url = excluded.url
				then settled_cursor else null end,
			url = excluded.url, secret = excluded.secret,
			updated_at = excluded.updated_at`
}

export const removeFeedbackSource = (sql: Sql, project: string) =>
	sql`delete from feedback_source where project = ${project} returning project`
		.length > 0

/**
 * Moves where the next read starts. Only for the URL it was read from: a
 * cursor is the endpoint's own and means nothing to another.
 */
export function settleFeedback(
	sql: Sql,
	source: { project: string; url: string },
	cursor: string | null
) {
	sql`
		update feedback_source set settled_cursor = ${cursor}
		where project = ${source.project} and url = ${source.url}`
}

export const feedbackTriage = (sql: Sql, project: string) =>
	sql<FeedbackTriageType>`
		select project, feedback_id, outcome, room, issue, repo, note, agent, at
		from feedback_triage where project = ${project}`

export function offerFeedback(
	sql: Sql,
	project: string,
	ids: Array<string>,
	at: string
) {
	for (const id of ids) {
		sql`
			insert into feedback_offer (project, feedback_id, at)
			values (${project}, ${id}, ${at})
			on conflict (project, feedback_id) do update set at = excluded.at`
	}
}

/** The items of `project` handed to a triage run since `since`. */
export const offeredSince = (sql: Sql, project: string, since: string) =>
	sql<{ feedback_id: string }>`
		select feedback_id from feedback_offer
		where project = ${project} and at >= ${since}`.map((row) => row.feedback_id)

/**
 * The repository a triage's issue is on: one of the project's, by
 * owner/name, or its main one when none is named. Null without an issue.
 */
export function issueRepo(
	repos: Array<string>,
	issue: number | null,
	repo: string | null
): { ok: true; repo: string | null } | { ok: false; error: string } {
	if (issue === null) return { ok: true, repo: null }
	if (!repos.length) {
		return {
			ok: false,
			error:
				'This project has no repository on GitHub, so an item cannot be filed or planned against an issue. Use for_admin.',
		}
	}
	if (repo === null) return { ok: true, repo: repos[0] }
	const found = repos.find((own) => own.toLowerCase() === repo.toLowerCase())
	return found
		? { ok: true, repo: found }
		: {
				ok: false,
				error: `${repo} is not one of this project's repositories: ${repos.join(', ')}.`,
			}
}

/** Records a triage of an offered item. False when it was never offered. */
export function triageFeedback(
	sql: Sql,
	input: {
		project: string
		feedbackId: string
		outcome: FeedbackOutcome
		room: RoomKey
		issue: number | null
		repo: string | null
		note: string | null
		agent: string
	},
	at: string
) {
	const offered = sql`
		select 1 from feedback_offer
		where project = ${input.project} and feedback_id = ${input.feedbackId}`
	if (!offered.length) return false
	sql`
		insert into feedback_triage
			(project, feedback_id, outcome, room, issue, repo, note, agent, at)
		values (${input.project}, ${input.feedbackId}, ${input.outcome}, ${input.room},
			${input.issue}, ${input.repo}, ${input.note}, ${input.agent}, ${at})
		on conflict (project, feedback_id) do update set
			outcome = excluded.outcome, room = excluded.room, issue = excluded.issue,
			repo = excluded.repo, note = excluded.note, agent = excluded.agent,
			at = excluded.at`
	return true
}

/** What a project's removal takes with it. */
export function forgetProjectFeedback(sql: Sql, project: string) {
	sql`delete from feedback_source where project = ${project}`
	sql`delete from feedback_triage where project = ${project}`
	sql`delete from feedback_offer where project = ${project}`
}
