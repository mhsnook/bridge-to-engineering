import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { charterKindFor, deleteKept, moveKept, notices, readKept } from './kept'
import type { Sql } from './paintings'

const AT = '2026-12-02T10:00:00.000Z'

function room() {
	const db = new DatabaseSync(':memory:')
	db.exec(`
		create table todo (
			id integer primary key autoincrement, agent text not null,
			text text not null, note text, done integer not null default 0,
			at text not null, done_at text
		);
		create table memory (
			id integer primary key autoincrement, agent text not null,
			text text not null, at text not null,
			kind text not null default 'fact', domain text
		);
		create table open_item (
			id integer primary key autoincrement, agent text not null,
			title text not null, tag text, at text not null, closed_at text
		);
		create table common_knowledge (
			id integer primary key autoincrement, text text not null,
			at text not null
		);
		create table charter (
			id integer primary key autoincrement, kind text not null,
			text text not null, why text, status text not null,
			at text not null, kept_at text,
			room text not null default 'command'
		);
		create table project (key text primary key, name text not null);
		insert into project values ('sunlo', 'Sunlo');
	`)
	const sql: Sql = <T>(
		strings: TemplateStringsArray,
		...values: Array<string | number | null>
	) => db.prepare(strings.join('?')).all(...values) as Array<T>
	return { db, sql }
}

const memory = (sql: Sql, agent: string, text: string, kind = 'fact') =>
	sql<{ id: number }>`
		insert into memory (agent, text, at, kind)
		values (${agent}, ${text}, '2026-11-01', ${kind}) returning id`[0].id

const charter = (sql: Sql, room: string, kind: string, text: string) =>
	sql<{ id: number }>`
		insert into charter (room, kind, text, status, at, kept_at)
		values (${room}, ${kind}, ${text}, 'kept', '2026-11-01', '2026-11-01')
		returning id`[0].id

describe('reading everything kept', () => {
	it('lists every agent, open items only, and kept charter entries only', () => {
		const { db, sql } = room()
		memory(sql, 'command-2', 'Retention is day-7 returners', 'metric')
		memory(sql, 'command', 'A row from before the seats')
		db.exec(`
			insert into todo (agent, text, done, at, done_at) values
				('product-1', 'Old and done', 1, '2026-01-01', '2026-01-02');
			insert into open_item (agent, title, at, closed_at) values
				('product-1', 'Open', '2026-11-01', null),
				('product-1', 'Closed', '2026-11-01', '2026-11-02');
			insert into charter (room, kind, text, status, at) values
				('command-1', 'lesson', 'Proposed', 'proposed', '2026-11-01');
			insert into common_knowledge (text, at) values ('Call me Mo', '2026-11-01');
		`)
		charter(sql, 'project:sunlo', 'rule', 'Lower bar for admin tests')
		const kept = readKept(sql)
		expect(kept.memory.map((row) => [row.agent, row.kind])).toEqual([
			['command-2', 'metric'],
		])
		expect(kept.todos).toMatchObject([{ text: 'Old and done', done: true }])
		expect(kept.openItems.map((row) => row.title)).toEqual(['Open'])
		expect(kept.charter).toMatchObject([
			{ owner: 'project:sunlo', kind: 'rule', keptAt: '2026-11-01' },
		])
		expect(kept.knowledge.map((row) => row.text)).toEqual(['Call me Mo'])
	})
})

describe('a bulk delete', () => {
	it('deletes memories and to-dos, closes open items and drops charter entries', () => {
		const { db, sql } = room()
		const a = memory(sql, 'product-1', 'First')
		const b = memory(sql, 'product-1', 'Second')
		db.exec(`
			insert into todo (agent, text, at) values ('product-1', 'Ship it', '2026-11-01');
			insert into open_item (agent, title, at) values ('command-1', 'Budget?', '2026-11-01');
			insert into common_knowledge (text, at) values ('Call me Mo', '2026-11-01');
		`)
		const rule = charter(sql, 'project:sunlo', 'rule', 'A rule')
		const result = deleteKept(
			sql,
			[
				{ type: 'memory', id: a },
				{ type: 'memory', id: b },
				{ type: 'memory', id: b },
				{ type: 'todo', id: 1 },
				{ type: 'open-item', id: 1 },
				{ type: 'charter', id: rule },
				{ type: 'knowledge', id: 1 },
				{ type: 'memory', id: 999 },
			],
			AT
		)
		expect(result.count).toBe(6)
		expect(result.charters).toEqual(['project:sunlo'])
		expect(result.knowledge).toBe(true)
		expect(result.notices).toEqual([
			{
				agent: 'product-1',
				what: 'deleted 2 of your memories: "First", "Second"; deleted your to-do: "Ship it"',
			},
			{ agent: 'command-1', what: 'closed your open item: "Budget?"' },
		])
		expect(sql`select * from memory`).toEqual([])
		expect(sql`select closed_at from open_item`).toEqual([{ closed_at: AT }])
		expect(sql`select status from charter`).toEqual([{ status: 'dropped' }])
	})
})

describe('a bulk move', () => {
	it('moves memories between agents and tells both sides once', () => {
		const { sql } = room()
		const ids = ['One', 'Two', 'Three'].map((text) =>
			memory(sql, 'command-2', text, 'chart')
		)
		const mine = memory(sql, 'product-1', 'Already there')
		const result = moveKept(
			sql,
			{
				items: [...ids, mine].map((id) => ({ type: 'memory', id })),
				to: 'product-1',
			},
			AT
		)
		expect(result).toEqual({
			count: 3,
			charters: [],
			knowledge: false,
			notices: [
				{
					agent: 'command-2',
					what: 'moved 3 of your memories to Miles: "One", "Two", "Three"',
				},
				{
					agent: 'product-1',
					what: `gave you 3 of Data's memories: "One", "Two", "Three"`,
				},
			],
		})
		expect(sql`select agent, kind from memory order by id`).toEqual([
			{ agent: 'product-1', kind: 'chart' },
			{ agent: 'product-1', kind: 'chart' },
			{ agent: 'product-1', kind: 'chart' },
			{ agent: 'product-1', kind: 'fact' },
		])
	})

	it('refuses a batch that mixes workspace rows and charter entries', () => {
		const { sql } = room()
		const id = memory(sql, 'command-2', 'One')
		const rule = charter(sql, 'project:sunlo', 'rule', 'A rule')
		const result = moveKept(
			sql,
			{
				items: [
					{ type: 'memory', id },
					{ type: 'charter', id: rule },
				],
				to: 'product-1',
			},
			AT
		)
		expect(result).toHaveProperty('error')
		expect(sql`select agent from memory`).toEqual([{ agent: 'command-2' }])
	})

	it('refuses to move a memory to a charter, or to a project that is not there', () => {
		const { sql } = room()
		const id = memory(sql, 'command-2', 'One')
		const rule = charter(sql, 'command-1', 'lesson', 'A lesson')
		expect(
			moveKept(sql, { items: [{ type: 'memory', id }], to: 'crew' }, AT)
		).toHaveProperty('error')
		expect(
			moveKept(
				sql,
				{ items: [{ type: 'charter', id: rule }], to: 'project:nope' },
				AT
			)
		).toHaveProperty('error')
	})

	it("moves a charter entry into a project's rules as a rule, and back as the kind asked", () => {
		const { sql } = room()
		const id = charter(sql, 'command-1', 'lesson', 'Ask before spending')
		const toProject = moveKept(
			sql,
			{ items: [{ type: 'charter', id }], to: 'project:sunlo' },
			AT
		)
		expect(toProject).toMatchObject({
			count: 1,
			notices: [],
			charters: ['project:sunlo', 'command-1'],
		})
		expect(sql`select room, kind from charter`).toEqual([
			{ room: 'project:sunlo', kind: 'rule' },
		])
		moveKept(
			sql,
			{ items: [{ type: 'charter', id }], to: 'product-2', kind: 'lesson' },
			AT
		)
		expect(sql`select id, room, kind from charter`).toEqual([
			{ id, room: 'product-2', kind: 'lesson' },
		])
	})

	it("moves between the crew's charter and a room's charter", () => {
		const { db, sql } = room()
		db.exec(
			`insert into common_knowledge (text, at) values ('Call me Mo', '2026-10-01')`
		)
		const result = moveKept(
			sql,
			{ items: [{ type: 'knowledge', id: 1 }], to: 'command-1' },
			AT
		)
		expect(result).toMatchObject({ count: 1, knowledge: true })
		expect(sql`select * from common_knowledge`).toEqual([])
		expect(
			sql`select room, kind, text, status, at, kept_at from charter`
		).toEqual([
			{
				room: 'command-1',
				kind: 'principle',
				text: 'Call me Mo',
				status: 'kept',
				at: '2026-10-01',
				kept_at: AT,
			},
		])
		const [{ id }] = sql<{ id: number }>`select id from charter`
		moveKept(sql, { items: [{ type: 'charter', id }], to: 'crew' }, AT)
		expect(sql`select text, at from common_knowledge`).toEqual([
			{ text: 'Call me Mo', at: '2026-10-01' },
		])
		expect(sql`select * from charter`).toEqual([])
	})

	it("refuses to move an entry with a reason into the crew's charter, which keeps none", () => {
		const { db, sql } = room()
		const id = charter(sql, 'command-1', 'lesson', 'Ask before spending')
		db.exec(`update charter set why = 'The Q3 budget miss'`)
		expect(
			moveKept(sql, { items: [{ type: 'charter', id }], to: 'crew' }, AT)
		).toHaveProperty('error')
		expect(sql`select room, why from charter`).toEqual([
			{ room: 'command-1', why: 'The Q3 budget miss' },
		])
		expect(sql`select * from common_knowledge`).toEqual([])
	})

	it('changes nothing when one entry is too long for a charter', () => {
		const { db, sql } = room()
		db.exec(`
			insert into common_knowledge (text, at) values
				('Short', '2026-10-01'), ('${'x'.repeat(301)}', '2026-10-01');
		`)
		const result = moveKept(
			sql,
			{
				items: [
					{ type: 'knowledge', id: 1 },
					{ type: 'knowledge', id: 2 },
				],
				to: 'project:sunlo',
			},
			AT
		)
		expect(result).toHaveProperty('error')
		expect(sql`select count(*) as n from common_knowledge`).toEqual([{ n: 2 }])
		expect(sql`select * from charter`).toEqual([])
	})
})

describe('what an agent hears about a batch', () => {
	it('quotes the first five, cut to one short line each', () => {
		const texts = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
		const [notice] = notices(
			texts.map((text) => ({
				agent: 'product-1' as const,
				verb: 'deleted' as const,
				type: 'todo' as const,
				text,
			}))
		)
		expect(notice.what).toBe(
			'deleted 7 of your to-dos: "a", "b", "c", "d", "e", and 2 more'
		)
		const [long] = notices([
			{
				agent: 'product-1',
				verb: 'moved-out',
				type: 'memory',
				text: `${'word '.repeat(40)}\nend`,
				other: 'product-2',
			},
		])
		expect(long.what).toMatch(
			/^moved your memory to Keiko: "(word ){19}word…"$/
		)
	})

	it('keeps a principle or lesson as it was, and makes a rule in a project', () => {
		expect(charterKindFor('project:sunlo', 'lesson', 'principle')).toBe('rule')
		expect(charterKindFor('command-1', 'lesson', 'principle')).toBe('lesson')
		expect(charterKindFor('command-1', 'rule', 'lesson')).toBe('lesson')
		expect(charterKindFor('command-1', null, undefined)).toBe('principle')
	})
})
