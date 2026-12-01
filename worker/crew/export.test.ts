import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { keepsakes } from './export'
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
		const { document } = keepsakes(sql, '2026-12-01')
		expect(document).toMatchObject([
			{ name: 'Empty', revision: 0, text: null },
			{ name: 'Roadmap', revision: 2, text: 'new plan' },
		])
	})

	it('keeps memories and leaves messages out', () => {
		const { db, sql } = room()
		db.exec(`
			insert into memory values (1, 'product-1', 'Ships on Fridays', '2026-11-01');
			insert into message values ('m1', 'hello');
		`)
		const out = keepsakes(sql, '2026-12-01')
		expect(out.memory).toMatchObject([{ text: 'Ships on Fridays' }])
		expect(out).not.toHaveProperty('message')
	})
})
