import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { keepsakes, keepsakesYaml } from './export'
import type { Sql } from './paintings'

function room() {
	const db = new DatabaseSync(':memory:')
	db.exec(`
		create table character (agent text primary key, text text, at text);
		create table memory (id integer primary key, agent text, text text, at text);
		create table todo (id integer primary key, agent text, text text, at text);
		create table open_item (id integer primary key, agent text, title text, at text);
		create table common_knowledge (id integer primary key, text text, at text);
		create table charter (id integer primary key, room text, text text);
		create table project (key text primary key, name text, created_at text);
		create table project_repo (repo text primary key, project text, position integer);
		create table focus (
			project text primary key, state text, stance text, milestone text,
			updated_at text
		);
		create table standard (
			id integer primary key, name text, rule text, notes text, status text
		);
		create table standard_adoption (
			standard integer, project text, repo text, state text, note text,
			review_at text
		);
		create table painter_style (id integer primary key, name text);
		create table document (
			id integer primary key, room text, name text, revision integer
		);
		create table document_revision (
			document integer, revision integer, text text, summary text,
			by text, by_name text, at text
		);
		create table message (id text primary key, body text);
	`)
	const sql: Sql = <T>(
		strings: TemplateStringsArray,
		...values: Array<string | number | null>
	) => db.prepare(strings.join('?')).all(...values) as Array<T>
	return { db, sql }
}

describe('the keepsakes export', () => {
	it("gives each document's current text, not its history", () => {
		const { db, sql } = room()
		db.exec(`
			insert into document values (1, 'command', 'Roadmap', 2), (2, 'command', 'Empty', 0);
			insert into document_revision values
				(1, 1, 'old plan', 's', 'command-1', 'Riker', '2026-11-01'),
				(1, 2, 'new plan', 's', 'command-1', 'Riker', '2026-11-02');
		`)
		expect(keepsakes(sql, '2026-12-01').documents).toEqual([
			{ room: 'command', name: 'Empty' },
			{
				room: 'command',
				name: 'Roadmap',
				text: 'new plan',
				by_name: 'Riker',
				at: '2026-11-02',
			},
		])
	})

	it('files memories under their agent, and leaves messages out', () => {
		const { db, sql } = room()
		db.exec(`
			insert into memory values (1, 'product-1', 'Ships on Fridays', '2026-11-01');
			insert into message values ('m1', 'hello');
		`)
		const out = keepsakes(sql, '2026-12-01')
		const product1 = out.agents.find((agent) => agent.agent === 'product-1')
		expect(product1?.memory).toEqual([
			{ text: 'Ships on Fridays', at: '2026-11-01' },
		])
		expect(out).not.toHaveProperty('message')
	})

	it("lists each project's repositories, the main one first", () => {
		const { db, sql } = room()
		db.exec(`
			insert into project values ('scenetest', 'Scenetest', '2026-11-01');
			insert into project_repo values
				('mhsnook/scenetest-cli', 'scenetest', 1),
				('mhsnook/scenetest', 'scenetest', 0);
		`)
		expect(keepsakes(sql, '2026-12-01').projects).toEqual([
			{
				key: 'scenetest',
				name: 'Scenetest',
				created_at: '2026-11-01',
				repos: ['mhsnook/scenetest', 'mhsnook/scenetest-cli'],
			},
		])
	})

	it("keeps each project's focus", () => {
		const { db, sql } = room()
		db.exec(`
			insert into focus values ('tide', 'parked', 'Security fixes only.', null, '2026-12-01');
		`)
		expect(keepsakes(sql, '2026-12-02').focus).toEqual([
			{
				project: 'tide',
				state: 'parked',
				stance: 'Security fixes only.',
				updated_at: '2026-12-01',
			},
		])
	})

	it("keeps each standard with every repository's adoption, but not a dropped proposal", () => {
		const { db, sql } = room()
		db.exec(`
			insert into standard values
				(1, 'ship-pr', 'Every repository has a /ship-pr skill.', '', 'retired'),
				(2, 'old idea', 'x', '', 'dropped');
			insert into standard_adoption values
				(1, 'sunlo', 'mhsnook/sunlo', 'differs', 'Ships by hand', '2027-03-01');
		`)
		expect(keepsakes(sql, '2026-12-02').standards).toEqual([
			{
				name: 'ship-pr',
				rule: 'Every repository has a /ship-pr skill.',
				status: 'retired',
				adoption: [
					{
						project: 'sunlo',
						repo: 'mhsnook/sunlo',
						state: 'differs',
						note: 'Ships by hand',
						review_at: '2027-03-01',
					},
				],
			},
		])
	})

	it('writes YAML that reads back the same, with long text as a block', () => {
		const { db, sql } = room()
		db.exec(`
			insert into common_knowledge values (1, 'Line one.
Line two.', '2026-11-01');
		`)
		const text = keepsakesYaml(sql, '2026-12-01')
		expect(text).toContain('  - |-\n    Line one.\n    Line two.')
		expect(parse(text)).toEqual(keepsakes(sql, '2026-12-01'))
	})
})
