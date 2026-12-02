import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import {
	feedbackSources,
	feedbackTriage,
	forgetProjectFeedback,
	offerFeedback,
	offeredSince,
	removeFeedbackSource,
	saveFeedbackSource,
	scopeFeedbackByProject,
	settleFeedback,
	triageFeedback,
} from './feedback-store'
import type { Sql } from './paintings'

// The tables as the room creates them now.
const SCOPED = `
	create table feedback_triage (
		project text not null, feedback_id text not null, outcome text not null,
		room text not null, issue integer, note text, agent text not null,
		at text not null, primary key (project, feedback_id)
	);
	create table feedback_offer (
		project text not null, feedback_id text not null, at text not null,
		primary key (project, feedback_id)
	);
	create table feedback_source (
		project text primary key, url text not null, secret text not null,
		settled_cursor text, updated_at text not null
	);
`

// The tables as a room from before projects has them.
const UNSCOPED = `
	create table feedback_triage (
		feedback_id text primary key, outcome text not null, room text not null,
		issue integer, note text, agent text not null, at text not null
	);
	create table feedback_offer (
		feedback_id text primary key, at text not null
	);
`

function room(schema = SCOPED) {
	const db = new DatabaseSync(':memory:')
	db.exec(schema)
	const sql: Sql = <T>(
		strings: TemplateStringsArray,
		...values: Array<string | number | null>
	) => db.prepare(strings.join('?')).all(...values) as Array<T>
	return { db, sql }
}

const at = '2026-12-02T00:00:00.000Z'
const triageOf = (project: string, feedbackId: string) => ({
	project,
	feedbackId,
	outcome: 'spam' as const,
	room: 'product-1' as const,
	issue: null,
	note: 'A test',
	agent: 'product-1',
})

describe('scopeFeedbackByProject', () => {
	it("gives a room's old triage and offers to the project", () => {
		const { db, sql } = room(UNSCOPED)
		db.exec(`
			insert into feedback_triage values
				('0b7c', 'filed', 'product-1', 880, 'n', 'product-1', '${at}');
			insert into feedback_offer values ('0b7c', '${at}');
		`)
		scopeFeedbackByProject(sql, 'sunlo')
		expect(feedbackTriage(sql, 'sunlo')).toEqual([
			{
				project: 'sunlo',
				feedback_id: '0b7c',
				outcome: 'filed',
				room: 'product-1',
				issue: 880,
				note: 'n',
				agent: 'product-1',
				at,
			},
		])
		expect(triageFeedback(sql, triageOf('sunlo', '0b7c'), at)).toBe(true)
		expect(triageFeedback(sql, triageOf('other', '0b7c'), at)).toBe(false)
	})

	it('leaves a room that already has the new tables alone', () => {
		const { sql } = room()
		offerFeedback(sql, 'sunlo', ['a'], at)
		triageFeedback(sql, triageOf('sunlo', 'a'), at)
		scopeFeedbackByProject(sql, 'sunlo')
		scopeFeedbackByProject(sql, 'sunlo')
		expect(feedbackTriage(sql, 'sunlo')).toHaveLength(1)
	})
})

describe('triage', () => {
	it('keeps the same id apart in two projects', () => {
		const { sql } = room()
		offerFeedback(sql, 'sunlo', ['1'], at)
		offerFeedback(sql, 'other', ['1'], at)
		triageFeedback(sql, triageOf('sunlo', '1'), at)
		triageFeedback(sql, { ...triageOf('other', '1'), outcome: 'planned' }, at)
		expect(feedbackTriage(sql, 'sunlo')[0].outcome).toBe('spam')
		expect(feedbackTriage(sql, 'other')[0].outcome).toBe('planned')
	})

	it('says which items a run has had since a time', () => {
		const { sql } = room()
		offerFeedback(sql, 'sunlo', ['old'], '2026-12-01T00:00:00.000Z')
		offerFeedback(sql, 'sunlo', ['new'], at)
		offerFeedback(sql, 'other', ['new'], at)
		expect(offeredSince(sql, 'sunlo', '2026-12-01T12:00:00.000Z')).toEqual([
			'new',
		])
	})

	it('refuses an item no run was given', () => {
		const { sql } = room()
		offerFeedback(sql, 'sunlo', ['1'], at)
		expect(triageFeedback(sql, triageOf('sunlo', '2'), at)).toBe(false)
		expect(feedbackTriage(sql, 'sunlo')).toEqual([])
	})
})

describe('feedback sources', () => {
	const source = {
		project: 'sunlo',
		url: 'https://a.example/feedback',
		secret: 'FEEDBACK_TOKEN_SUNLO',
	}

	it('keeps the cursor for its URL, and starts again for a new one', () => {
		const { sql } = room()
		saveFeedbackSource(sql, source, at)
		settleFeedback(sql, source, 'c1')
		saveFeedbackSource(sql, source, at)
		expect(feedbackSources(sql)[0].settled_cursor).toBe('c1')
		// A read from the old URL that ends after the change settles nothing.
		const moved = { ...source, url: 'https://b.example/feedback' }
		saveFeedbackSource(sql, moved, at)
		settleFeedback(sql, source, 'c2')
		expect(feedbackSources(sql)).toEqual([{ ...moved, settled_cursor: null }])
	})

	it('goes with its project, with the triage', () => {
		const { sql } = room()
		saveFeedbackSource(sql, source, at)
		offerFeedback(sql, 'sunlo', ['1'], at)
		triageFeedback(sql, triageOf('sunlo', '1'), at)
		forgetProjectFeedback(sql, 'sunlo')
		expect(feedbackSources(sql)).toEqual([])
		expect(feedbackTriage(sql, 'sunlo')).toEqual([])
		expect(removeFeedbackSource(sql, 'sunlo')).toBe(false)
	})
})
