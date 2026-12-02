import {
	GITHUB_DEPLOY_DAYS,
	mergeTicksOf,
	sameRepo,
	type GithubDeployType,
	type GithubEventType,
} from '../../shared/crew'
import {
	VERIFICATIONS_PER_HOUR,
	VERIFY_BRIEFING_MAX,
	VERIFY_OFFER_DAYS,
	VERIFY_RUN_MS,
	VerifyPlanSchema,
	VerifyStepResultSchema,
	type VerificationType,
	type VerifyPlanType,
	type VerifyStepResultType,
} from '../../shared/verify'
import { daysBefore, plainLine } from '../crew/github-log'
import { HOUR, leftThisHour } from '../crew/hourly'
import type { Sql } from '../crew/paintings'

// The room's `verification` table: one row per check of a merged pull
// request. The SQL that creates it is in CrewRoom's constructor.

// A merge older than this when its commit goes live is not offered, so the
// first build after this ships does not offer every merge the room keeps.
export const OFFER_WINDOW_DAYS = 2
// A run still marked running this long after it started was lost, such as
// when the room restarted under it.
export const LOST_RUN_MS = VERIFY_RUN_MS * 5
export const REASON_MAX = 300

type Row = {
	id: number
	project: string
	repo: string
	number: number
	sha: string
	title: string
	url: string
	state: VerificationType['state']
	reason: string | null
	plan: string | null
	results: string | null
	by: string | null
	requested_by: string | null
	offered_at: string
	decided_at: string | null
	started_at: string | null
	finished_at: string | null
	report_id: string | null
}

const parsed = <T>(text: string | null, parse: (value: unknown) => T) => {
	if (!text) return null
	try {
		return parse(JSON.parse(text))
	} catch {
		return null
	}
}

const toVerification = (row: Row): VerificationType => ({
	id: row.id,
	project: row.project,
	repo: row.repo,
	number: row.number,
	sha: row.sha,
	title: row.title,
	url: row.url,
	state: row.state,
	reason: row.reason,
	plan: parsed(row.plan, (value) => VerifyPlanSchema.parse(value)),
	results: parsed(row.results, (value) =>
		VerifyStepResultSchema.array().parse(value)
	),
	by: row.by,
	requestedBy: row.requested_by,
	offeredAt: row.offered_at,
	decidedAt: row.decided_at,
	startedAt: row.started_at,
	finishedAt: row.finished_at,
	reportId: row.report_id,
})

export const verificationById = (sql: Sql, id: number) => {
	const row = sql<Row>`select * from verification where id = ${id}`[0]
	return row ? toVerification(row) : null
}

// The checks of the last GITHUB_DEPLOY_DAYS, newest first: the window in
// which a merged line shows its ticks.
export const verifications = (sql: Sql, at = Date.now()) =>
	sql<Row>`
		select * from verification
		where offered_at >= ${daysBefore(at, GITHUB_DEPLOY_DAYS)}
		order by id desc`.map(toVerification)

// A merged pull request's line in a project's room, as the offer reads it.
export type MergedLine = {
	messageId: string
	at: string
	project: string
	event: GithubEventType & { sha: string }
}

// The merged lines of the last `days`, with their commit.
export function mergedLines(
	sql: Sql,
	since: string
): Array<{ id: string; at: string; place: string; github: string }> {
	return sql`
		select id, at, place, github from message
		where github is not null
			and json_extract(github, '$.action') = 'merged'
			and json_extract(github, '$.sha') is not null
			and at >= ${since}
		order by at`
}

// The repository of a line: its own, or, for a line from before lines named
// one, the project's main repository.
export const lineRepo = (line: MergedLine, main: string | null) =>
	line.event.repo ?? main

// Offers each merged pull request whose commit is now live on every Worker
// built from it, once: the first time the room sees its blue ticks.
// `origins` holds the projects whose site a browser may check; a project
// with none gets no offer, since there is nothing to check. The new ids.
export function offerLive(
	sql: Sql,
	input: {
		lines: Array<MergedLine & { repo: string }>
		deploys: Array<GithubDeployType>
		origins: ReadonlyMap<string, string>
		at?: number
	}
): Array<number> {
	const at = input.at ?? Date.now()
	const offered: Array<number> = []
	for (const line of input.lines) {
		if (!input.origins.has(line.project)) continue
		if (line.at < daysBefore(at, OFFER_WINDOW_DAYS)) continue
		const builds = input.deploys.filter(
			(deploy) =>
				deploy.project === line.project &&
				sameRepo(deploy.repo, line.repo) &&
				deploy.sha === line.event.sha
		)
		if (mergeTicksOf(builds) !== 'live') continue
		const seen = sql`
			select 1 from verification
			where project = ${line.project} and repo = ${line.repo}
				and number = ${line.event.number}`.length
		if (seen) continue
		offered.push(insertOffer(sql, line, null, at))
	}
	return offered
}

function insertOffer(
	sql: Sql,
	line: MergedLine & { repo: string },
	requestedBy: string | null,
	at: number
) {
	return sql<{ id: number }>`
		insert into verification
			(project, repo, number, sha, title, url, message_id, state, requested_by, offered_at)
		values (${line.project}, ${line.repo}, ${line.event.number}, ${line.event.sha},
			${plainLine(line.event.title, 200)}, ${line.event.url}, ${line.messageId},
			'offered', ${requestedBy}, ${new Date(at).toISOString()})
		returning id`[0].id
}

// The admin's "Verify this": an offer the agent should take up now. A check
// already waiting or running for the pull request is marked as asked for
// instead of starting another.
export function requestCheck(
	sql: Sql,
	line: MergedLine & { repo: string },
	by: string,
	at = Date.now()
) {
	const active = sql<{ id: number }>`
		select id from verification
		where project = ${line.project} and repo = ${line.repo}
			and number = ${line.event.number}
			and state in ('offered', 'proposed', 'running')
		order by id desc limit 1`[0]
	if (active) {
		sql`update verification set requested_by = ${by} where id = ${active.id}`
		return { id: active.id, created: false }
	}
	return { id: insertOffer(sql, line, by, at), created: true }
}

// Plans written in the last hour, each of which runs: the cap on runs.
export const verificationsLeft = (sql: Sql, at = Date.now()) =>
	leftThisHour(
		VERIFICATIONS_PER_HOUR,
		(since) =>
			sql<{ count: number }>`
				select count(*) as count from verification
				where plan is not null and decided_at >= ${since}`[0].count,
		at
	)

export type Decided = { ok: true } | { ok: false; error: string }

function offeredOnly(sql: Sql, id: number): Decided {
	const row = sql<Pick<Row, 'state'>>`
		select state from verification where id = ${id}`[0]
	if (!row) return { ok: false, error: `No verification ${id}.` }
	if (row.state !== 'offered') {
		return {
			ok: false,
			error: `Verification ${id} is already ${row.state}; it was decided.`,
		}
	}
	return { ok: true }
}

// The agent's plan, already checked against the project's origin.
export function proposePlan(
	sql: Sql,
	input: { id: number; agent: string; plan: VerifyPlanType },
	at = Date.now()
): Decided {
	const offered = offeredOnly(sql, input.id)
	if (!offered.ok) return offered
	const left = verificationsLeft(sql, at)
	if (left === 0) {
		return {
			ok: false,
			error: `The browser has run ${VERIFICATIONS_PER_HOUR} checks this hour, its limit. Leave this one offered and plan it on a later run.`,
		}
	}
	sql`
		update verification set state = 'proposed', plan = ${JSON.stringify(input.plan)},
			by = ${input.agent}, decided_at = ${new Date(at).toISOString()}
		where id = ${input.id}`
	return { ok: true }
}

export function skipCheck(
	sql: Sql,
	input: { id: number; agent: string; reason: string },
	at = Date.now()
): Decided {
	const offered = offeredOnly(sql, input.id)
	if (!offered.ok) return offered
	const reason = plainLine(input.reason, REASON_MAX)
	if (!reason) return { ok: false, error: 'Give a one-line reason.' }
	sql`
		update verification set state = 'skipped', reason = ${reason},
			by = ${input.agent}, decided_at = ${new Date(at).toISOString()},
			finished_at = ${new Date(at).toISOString()}
		where id = ${input.id}`
	return { ok: true }
}

// Takes a proposed check for the browser, with no await between the read
// and the write, so a run starts once. Null when it is not waiting, or
// while another check runs: the browser takes one at a time.
export function startCheck(
	sql: Sql,
	id: number,
	at = Date.now()
): { plan: VerifyPlanType; project: string } | 'busy' | null {
	const row = sql<Row>`select * from verification where id = ${id}`[0]
	if (row?.state !== 'proposed') return null
	failLostRuns(sql, at)
	const running = sql`select 1 from verification where state = 'running'`.length
	if (running) return 'busy'
	const plan = toVerification(row).plan
	if (!plan) return null
	sql`
		update verification set state = 'running', started_at = ${new Date(at).toISOString()}
		where id = ${id}`
	return { plan, project: row.project }
}

// A run still marked running past LOST_RUN_MS was lost, such as when the
// room restarted under it.
function failLostRuns(sql: Sql, at: number) {
	return sql`
		update verification set state = 'failed', finished_at = ${new Date(at).toISOString()},
			reason = 'The run stopped before it finished.'
		where state = 'running'
			and started_at < ${new Date(at - LOST_RUN_MS).toISOString()}
		returning id`.length
}

// What the executor answered, with each screenshot already in the image
// store. The first failed step's detail is the check's reason. Null when
// the run was already given up as lost, so nothing reports it twice.
export function finishCheck(
	sql: Sql,
	id: number,
	results: Array<VerifyStepResultType>,
	at = Date.now()
) {
	const failed = results.find((step) => step.status === 'failed')
	const state = failed || !results.length ? 'failed' : 'passed'
	const index = failed ? results.indexOf(failed) : -1
	const reason = failed
		? plainLine(`Step ${index + 1}: ${failed.detail ?? 'failed'}`, REASON_MAX)
		: null
	const applied = sql`
		update verification set state = ${state}, results = ${JSON.stringify(results)},
			reason = ${reason}, finished_at = ${new Date(at).toISOString()}
		where id = ${id} and state = 'running'
		returning id`.length
	return applied ? state : null
}

// Removing a project removes its checks. A run still going finds its row
// gone, so finishCheck writes and posts nothing.
export function forgetProjectChecks(sql: Sql, project: string) {
	sql`delete from verification where project = ${project}`
}

export function setReport(sql: Sql, id: number, messageId: string) {
	sql`update verification set report_id = ${messageId} where id = ${id}`
}

// The hourly cron's upkeep: an offer no one decided on is skipped, a run
// the room lost is failed, and rows older than the merged lines' ticks go.
// True when a row changed.
export function tendChecks(sql: Sql, at = Date.now()) {
	const iso = new Date(at).toISOString()
	const expired = sql`
		update verification set state = 'skipped', finished_at = ${iso},
			reason = ${`No one decided within ${VERIFY_OFFER_DAYS} days.`}
		where state = 'offered' and offered_at < ${daysBefore(at, VERIFY_OFFER_DAYS)}
		returning id`.length
	const lost = failLostRuns(sql, at)
	const unstarted = sql`
		update verification set state = 'failed', finished_at = ${iso},
			reason = 'The run never started.'
		where state = 'proposed'
			and decided_at < ${new Date(at - HOUR).toISOString()}
		returning id`.length
	const pruned = sql`
		delete from verification
		where offered_at < ${daysBefore(at, GITHUB_DEPLOY_DAYS)}
		returning id`.length
	return expired + lost + unstarted + pruned > 0
}

// What VERIFY_AGENT's briefing carries: the offers waiting on it, and the
// checks that finished since it last heard, at most VERIFY_BRIEFING_MAX at
// a time; the rest come on later runs. The finished ones are read once,
// like the admin's changes: a run that fails does not hear them again.
export function takeBriefing(sql: Sql, at = Date.now()) {
	const offered = sql<Row>`
		select * from verification where state = 'offered'
		order by requested_by is null, id desc
		limit ${VERIFY_BRIEFING_MAX}`.map(toVerification)
	const waiting = sql<{ count: number }>`
		select count(*) as count from verification where state = 'offered'`[0].count
	const finished = sql<Row>`
		update verification set reported_at = ${new Date(at).toISOString()}
		where id in (
			select id from verification
			where state in ('passed', 'failed') and reported_at is null
			order by id desc limit ${VERIFY_BRIEFING_MAX})
		returning *`
		.map(toVerification)
		.toSorted((a, b) => a.id - b.id)
	return { offered, more: waiting - offered.length, finished }
}
