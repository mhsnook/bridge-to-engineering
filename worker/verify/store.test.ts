import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { GithubDeployType } from '../../shared/crew'
import {
	VERIFICATIONS_PER_HOUR,
	type VerifyPlanType,
} from '../../shared/verify'
import type { Sql } from '../crew/paintings'
import {
	finishCheck,
	forgetProjectChecks,
	mergedLines,
	offerLive,
	proposePlan,
	requestCheck,
	skipCheck,
	startCheck,
	takeBriefing,
	tendChecks,
	verificationById,
	verifications,
	type MergedLine,
} from './store'

// The table as CrewRoom's constructor creates it.
function room() {
	const db = new DatabaseSync(':memory:')
	const source = readRoomSource()
	db.exec(source)
	db.exec(`create table message (
		id text primary key, at text not null, place text not null, github text
	)`)
	const sql: Sql = <T>(
		strings: TemplateStringsArray,
		...values: Array<string | number | null>
	) => db.prepare(strings.join('?')).all(...values) as Array<T>
	return { db, sql }
}

import { readFileSync } from 'node:fs'
function readRoomSource() {
	const room = readFileSync('worker/crew/room.ts', 'utf8')
	const table = /create table if not exists verification \([\s\S]*?\);/.exec(
		room
	)?.[0]
	const index = /create index if not exists verification_pr[\s\S]*?;/.exec(
		room
	)?.[0]
	if (!table || !index) throw new Error('No verification table in the room')
	return `${table}\n${index}`
}

const now = Date.parse('2026-12-02T12:00:00Z')
const minutes = (n: number) => n * 60_000
const at = (ms: number) => new Date(ms).toISOString()

const line = (
	number: number,
	overrides: Partial<MergedLine> = {}
): MergedLine & { repo: string } => ({
	messageId: `m${number}`,
	at: at(now - minutes(30)),
	project: 'sunlo',
	repo: 'mhsnook/sunlo',
	event: {
		kind: 'pr',
		action: 'merged',
		number,
		title: `PR ${number}\nwith a newline`,
		url: `https://github.com/mhsnook/sunlo/pull/${number}`,
		sha: `${number}`.padStart(40, 'a'),
		repo: 'mhsnook/sunlo',
	},
	...overrides,
})

const deploy = (
	sha: string,
	overrides: Partial<GithubDeployType> = {}
): GithubDeployType => ({
	project: 'sunlo',
	repo: 'mhsnook/sunlo',
	worker: 'sunlo',
	sha,
	outcome: 'deployed',
	builtAt: at(now - minutes(20)),
	liveAt: at(now - minutes(10)),
	url: 'https://github.com/mhsnook/sunlo/runs/1',
	...overrides,
})

const origins = new Map([['sunlo', 'https://sunlo.app']])

const plan: VerifyPlanType = {
	goal: 'Asks once',
	frame: 'phone',
	steps: [
		{ kind: 'visit', to: '/learn' },
		{ kind: 'expect_text', text: 'Ask once' },
	],
}

describe('offerLive', () => {
	it('offers a merged pull request once every build of its commit is live, once', () => {
		const { sql } = room()
		const live = line(1)
		const waiting = line(2)
		const deploys = [
			deploy(live.event.sha),
			deploy(waiting.event.sha, { liveAt: null }),
		]
		const lines = [live, waiting]
		expect(offerLive(sql, { lines, deploys, origins, at: now })).toHaveLength(1)
		expect(offerLive(sql, { lines, deploys, origins, at: now })).toEqual([])
		const [check] = verifications(sql, now)
		expect(check).toMatchObject({
			number: 1,
			state: 'offered',
			title: 'PR 1 with a newline',
			by: null,
		})
	})

	it('offers nothing for a project with no site, a commit with no builds, or an old merge', () => {
		const { sql } = room()
		const old = line(3, { at: at(now - 3 * 86_400_000) })
		const noBuilds = line(4)
		const elsewhere = line(5, { project: 'scenetest' })
		const offered = offerLive(sql, {
			lines: [old, noBuilds, elsewhere],
			deploys: [
				deploy(old.event.sha),
				deploy(elsewhere.event.sha, { project: 'scenetest' }),
			],
			origins,
			at: now,
		})
		expect(offered).toEqual([])
	})

	it("counts only the line's own repository's builds", () => {
		const { sql } = room()
		const merged = line(6)
		const offered = offerLive(sql, {
			lines: [merged],
			deploys: [
				deploy(merged.event.sha),
				deploy(merged.event.sha, {
					repo: 'mhsnook/sunlo-other',
					liveAt: null,
				}),
			],
			origins,
			at: now,
		})
		expect(offered).toHaveLength(1)
	})
})

describe('mergedLines', () => {
	it("reads the room's merged lines with a commit", () => {
		const { db, sql } = room()
		const insert = db.prepare(
			'insert into message (id, at, place, github) values (?, ?, ?, ?)'
		)
		insert.run(
			'a',
			at(now),
			'project:sunlo',
			JSON.stringify({ action: 'merged', sha: 'x' })
		)
		insert.run(
			'b',
			at(now),
			'project:sunlo',
			JSON.stringify({ action: 'merged' })
		)
		insert.run(
			'c',
			at(now),
			'project:sunlo',
			JSON.stringify({ action: 'opened' })
		)
		insert.run('d', at(now), 'project:sunlo', null)
		expect(mergedLines(sql, at(now - 1)).map((row) => row.id)).toEqual(['a'])
	})
})

describe('deciding', () => {
	it('takes a plan or a skip only for an offer', () => {
		const { sql } = room()
		const { id } = requestCheck(sql, line(7), 'Admin', now)
		expect(proposePlan(sql, { id, agent: 'product-1', plan }, now)).toEqual({
			ok: true,
		})
		expect(verificationById(sql, id)).toMatchObject({
			state: 'proposed',
			plan,
			by: 'product-1',
			requestedBy: 'Admin',
		})
		const refused = skipCheck(
			sql,
			{ id, agent: 'product-1', reason: 'no' },
			now
		)
		expect(!refused.ok && refused.error).toContain('already proposed')
		expect(
			proposePlan(sql, { id: 999, agent: 'product-1', plan }, now).ok
		).toBe(false)
	})

	it('keeps a skip with its one-line reason', () => {
		const { sql } = room()
		const { id } = requestCheck(sql, line(8), 'Admin', now)
		expect(
			skipCheck(sql, { id, agent: 'product-1', reason: 'Only\ntests' }, now)
		).toEqual({ ok: true })
		expect(verificationById(sql, id)).toMatchObject({
			state: 'skipped',
			reason: 'Only tests',
		})
		expect(
			skipCheck(
				sql,
				{
					id: requestCheck(sql, line(9), 'A', now).id,
					agent: 'product-1',
					reason: '   ',
				},
				now
			).ok
		).toBe(false)
	})

	it('caps the plans an hour, since each one runs', () => {
		const { sql } = room()
		for (let number = 1; number <= VERIFICATIONS_PER_HOUR; number++) {
			const { id } = requestCheck(sql, line(number), 'A', now)
			expect(proposePlan(sql, { id, agent: 'product-1', plan }, now).ok).toBe(
				true
			)
		}
		const { id } = requestCheck(sql, line(99), 'A', now)
		const capped = proposePlan(sql, { id, agent: 'product-1', plan }, now)
		expect(!capped.ok && capped.error).toContain('its limit')
		expect(
			proposePlan(sql, { id, agent: 'product-1', plan }, now + minutes(61)).ok
		).toBe(true)
	})

	it('marks an active check as asked for instead of starting another', () => {
		const { sql } = room()
		const first = requestCheck(sql, line(10), 'A', now)
		const again = requestCheck(sql, line(10), 'B', now)
		expect(again).toEqual({ id: first.id, created: false })
		expect(verificationById(sql, first.id)?.requestedBy).toBe('B')
		skipCheck(sql, { id: first.id, agent: 'product-1', reason: 'copy' }, now)
		expect(requestCheck(sql, line(10), 'A', now).created).toBe(true)
	})
})

describe('running', () => {
	it('starts a proposed check once, one at a time', () => {
		const { sql } = room()
		const a = requestCheck(sql, line(11), 'A', now).id
		const b = requestCheck(sql, line(12), 'A', now).id
		proposePlan(sql, { id: a, agent: 'product-1', plan }, now)
		proposePlan(sql, { id: b, agent: 'product-1', plan }, now)
		expect(startCheck(sql, a, now)).toEqual({ plan, project: 'sunlo' })
		expect(startCheck(sql, a, now)).toBeNull()
		expect(startCheck(sql, b, now)).toBe('busy')
		expect(finishCheck(sql, a, [], now)).toBe('failed')
		expect(startCheck(sql, b, now)).not.toBeNull()
	})

	it('passes when every step passed, and names the first failure', () => {
		const { sql } = room()
		const a = requestCheck(sql, line(13), 'A', now).id
		proposePlan(sql, { id: a, agent: 'product-1', plan }, now)
		startCheck(sql, a, now)
		const passed = {
			status: 'passed' as const,
			detail: null,
			image: null,
			ms: 5,
		}
		expect(finishCheck(sql, a, [passed, passed], now)).toBe('passed')
		const b = requestCheck(sql, line(14), 'A', now).id
		proposePlan(sql, { id: b, agent: 'product-1', plan }, now)
		startCheck(sql, b, now)
		finishCheck(
			sql,
			b,
			[
				passed,
				{
					status: 'failed',
					detail: 'Did not find "Ask once" on /learn.',
					image: { id: 3, width: 780, height: 1688 },
					ms: 9,
				},
			],
			now
		)
		expect(verificationById(sql, b)).toMatchObject({
			state: 'failed',
			reason: 'Step 2: Did not find "Ask once" on /learn.',
			results: [
				passed,
				expect.objectContaining({ image: { id: 3, width: 780, height: 1688 } }),
			],
		})
	})
})

describe('a lost run', () => {
	it('stops blocking the browser once it is past its time, and its late result is dropped', () => {
		const { sql } = room()
		const lost = requestCheck(sql, line(30), 'A', now).id
		const next = requestCheck(sql, line(31), 'A', now).id
		proposePlan(sql, { id: lost, agent: 'product-1', plan }, now)
		proposePlan(sql, { id: next, agent: 'product-1', plan }, now)
		startCheck(sql, lost, now)
		expect(startCheck(sql, next, now + minutes(2))).toBe('busy')
		expect(startCheck(sql, next, now + minutes(11))).not.toBeNull()
		expect(verificationById(sql, lost)).toMatchObject({
			state: 'failed',
			reason: 'The run stopped before it finished.',
		})
		const late = [
			{ status: 'failed' as const, detail: 'x', image: null, ms: 1 },
		]
		expect(finishCheck(sql, lost, late, now + minutes(12))).toBeNull()
		expect(verificationById(sql, lost)?.results).toBeNull()
	})
})

describe('forgetProjectChecks', () => {
	it("removes a project's checks, and a run of one then finishes quietly", () => {
		const { sql } = room()
		const id = requestCheck(sql, line(50), 'A', now).id
		const other = requestCheck(
			sql,
			line(51, { project: 'scenetest' }),
			'A',
			now
		).id
		proposePlan(sql, { id, agent: 'product-1', plan }, now)
		startCheck(sql, id, now)
		forgetProjectChecks(sql, 'sunlo')
		expect(verificationById(sql, id)).toBeNull()
		expect(verificationById(sql, other)).not.toBeNull()
		expect(finishCheck(sql, id, [], now)).toBeNull()
	})
})

describe('tendChecks', () => {
	it('skips an old offer, fails a lost run, and prunes past the ticks', () => {
		const { sql } = room()
		const offered = requestCheck(sql, line(15), 'A', now - 4 * 86_400_000).id
		const lost = requestCheck(sql, line(16), 'A', now).id
		proposePlan(sql, { id: lost, agent: 'product-1', plan }, now)
		startCheck(sql, lost, now)
		const ancient = requestCheck(sql, line(17), 'A', now - 100 * 86_400_000).id
		expect(tendChecks(sql, now + minutes(5))).toBe(true)
		expect(verificationById(sql, offered)?.state).toBe('skipped')
		expect(verificationById(sql, lost)?.state).toBe('running')
		tendChecks(sql, now + minutes(30))
		expect(verificationById(sql, lost)).toMatchObject({
			state: 'failed',
			reason: 'The run stopped before it finished.',
		})
		expect(verificationById(sql, ancient)).toBeNull()
		expect(tendChecks(sql, now + minutes(31))).toBe(false)
	})
})

describe('takeBriefing', () => {
	it("lists the offers, the admin's first, and each outcome once", () => {
		const { sql } = room()
		const quiet = requestCheck(sql, line(18), 'A', now).id
		sql`update verification set requested_by = null where id = ${quiet}`
		const asked = requestCheck(sql, line(19), 'Admin', now).id
		const done = requestCheck(sql, line(20), 'A', now).id
		proposePlan(sql, { id: done, agent: 'product-1', plan }, now)
		startCheck(sql, done, now)
		finishCheck(sql, done, [], now)
		const first = takeBriefing(sql, now)
		expect(first.offered.map((check) => check.id)).toEqual([asked, quiet])
		expect(first.finished.map((check) => check.id)).toEqual([done])
		expect(takeBriefing(sql, now).finished).toEqual([])
	})

	it('keeps the outcomes past the cap for later runs', () => {
		const { sql } = room()
		const ids = Array.from({ length: 7 }, (_, index) => {
			const { id } = requestCheck(sql, line(40 + index), 'A', now)
			sql`update verification set state = 'passed' where id = ${id}`
			return id
		})
		expect(takeBriefing(sql, now).finished.map((check) => check.id)).toEqual(
			ids.slice(2)
		)
		expect(takeBriefing(sql, now).finished.map((check) => check.id)).toEqual(
			ids.slice(0, 2)
		)
	})
})
