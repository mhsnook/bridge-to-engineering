import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { columnsOf } from './github-log.fixture'
import {
	addConversationKeys,
	addTurnConversations,
	keyRunsByConversation,
} from './conversations'
import type { Sql } from './paintings'

// The run tables as production has them before the migration.
function oldRoom() {
	const db = new DatabaseSync(':memory:')
	db.exec(`
		create table message (
			id text primary key, thread_with text, thread_run_at text
		);
		create table run_message (
			agent text not null, message_id text not null,
			primary key (agent, message_id)
		);
		create table main_run (agent text primary key, at text not null);
		create table edit_log (
			agent text not null, what text not null, at text not null, run text
		);
		create table run (
			id integer primary key autoincrement, agent text not null, thread text
		);
		create table conversation_run (
			agent text not null, conversation text not null, at text not null,
			primary key (agent, conversation)
		);
	`)
	const sql: Sql = <T>(
		strings: TemplateStringsArray,
		...values: Array<string | number | null>
	) => db.prepare(strings.join('?')).all(...values) as Array<T>
	sql`insert into main_run values ('product-1', '2026-12-01T10:00:00Z')`
	sql`insert into message values ('root-1', 'command-2', '2026-12-01T10:05:00Z')`
	sql`insert into message values ('root-2', 'command-2', null)`
	sql`insert into run_message values ('product-1', 'm-1')`
	sql`insert into edit_log values ('product-1', 'saved memory', 'x', null)`
	sql`insert into edit_log values ('command-2', 'added to-do', 'x', 'root-1')`
	sql`insert into run (agent, thread) values ('product-1', null)`
	sql`insert into run (agent, thread) values ('command-2', 'root-1')`
	return sql
}

const migrate = (sql: Sql) => keyRunsByConversation(sql, columnsOf(sql))

function expectMigrated(sql: Sql) {
	expect(
		sql`select agent, conversation, at from conversation_run order by agent`
	).toEqual([
		{
			agent: 'command-2',
			conversation: 'thread:root-1',
			at: '2026-12-01T10:05:00Z',
		},
		{ agent: 'product-1', conversation: 'memory', at: '2026-12-01T10:00:00Z' },
	])
	expect(sql`select conversation from run_message`).toEqual([
		{ conversation: 'memory' },
	])
	expect(sql`select agent, run from edit_log order by agent`).toEqual([
		{ agent: 'command-2', run: 'thread:root-1' },
		{ agent: 'product-1', run: 'memory' },
	])
	expect(sql`select agent, conversation from run order by agent`).toEqual([
		{ agent: 'command-2', conversation: 'thread:root-1' },
		{ agent: 'product-1', conversation: 'memory' },
	])
	expect(sql`select id from message where thread_run_at is not null`).toEqual(
		[]
	)
	expect(columnsOf(sql)('main_run').size).toBe(0)
}

describe('keyRunsByConversation', () => {
	it('keys every run by the Flue conversation it is in', () => {
		const sql = oldRoom()
		migrate(sql)
		expectMigrated(sql)
	})

	it('changes nothing when it runs again', () => {
		const sql = oldRoom()
		migrate(sql)
		migrate(sql)
		expectMigrated(sql)
	})

	it('finishes after an attempt that stopped halfway', () => {
		// The columns are in, edit_log is half rewritten, and main_run is
		// still there.
		const sql = oldRoom()
		sql`alter table run_message add column conversation text not null default 'memory'`
		sql`alter table run add column conversation text`
		sql`update edit_log set run = 'thread:root-1' where run = 'root-1'`
		migrate(sql)
		expectMigrated(sql)
	})

	it('works on a room that never had a main_run table', () => {
		const sql = oldRoom()
		sql`drop table main_run`
		migrate(sql)
		expect(sql`select conversation from conversation_run`).toEqual([
			{ conversation: 'thread:root-1' },
		])
	})
})

describe('addConversationKeys', () => {
	it('records conversations, starts shared rooms afresh, and runs again safely', () => {
		const sql = oldRoom()
		sql`create table admin_change (id integer primary key, agent text, what text, at text)`
		sql`create table cursor (agent text, place text, at text, pending_at text)`
		sql`insert into cursor (agent, place, at) values ('product-1', 'ready', 'x')`
		sql`insert into cursor (agent, place, at) values ('product-1', 'project:sunlo', 'x')`
		sql`insert into cursor (agent, place, at) values ('product-1', 'room:product-1', 'x')`
		addConversationKeys(sql, columnsOf(sql))
		addConversationKeys(sql, columnsOf(sql))
		expect(columnsOf(sql)('admin_change').has('conversation')).toBe(true)
		expect(columnsOf(sql)('message').has('run')).toBe(true)
		expect(sql`select place from cursor`).toEqual([{ place: 'room:product-1' }])
	})
})

describe('addTurnConversations', () => {
	it('puts every earlier turn in memory, and runs again safely', () => {
		const sql = oldRoom()
		sql`
			create table dm_turn (
				message_id text primary key, agent text not null, submission text,
				at text not null, claimed integer not null default 0, reply_id text,
				done integer not null default 0
			)`
		sql`insert into dm_turn (message_id, agent, at) values ('m-1', 'product-1', 'x')`
		addTurnConversations(sql, columnsOf(sql))
		addTurnConversations(sql, columnsOf(sql))
		expect(sql`select conversation from dm_turn`).toEqual([
			{ conversation: 'memory' },
		])
		sql`insert into dm_turn (message_id, agent, at, conversation) values ('m-2', 'product-1', 'y', 'dm:r')`
		expect(sql`select conversation from dm_turn order by at`).toEqual([
			{ conversation: 'memory' },
			{ conversation: 'dm:r' },
		])
	})
})
