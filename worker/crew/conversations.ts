import { MAIN_RUN } from './runs'
import type { Sql } from './paintings'

// Runs were keyed two ways: an agent's main run by the agent alone
// (main_run, and a null edit_log.run), and a side-thread run by the
// thread's first message (message.thread_run_at, and that id in
// edit_log.run). Both become the Flue conversation the run is in: `memory`,
// or `thread:<first message id>`. Safe to run again after any part of it.
export function keyRunsByConversation(
	sql: Sql,
	columns: (table: string) => Set<string>
) {
	sql`
		create table if not exists conversation_run (
			agent text not null,
			conversation text not null,
			at text not null,
			primary key (agent, conversation)
		)`
	if (!columns('run_message').has('conversation')) {
		sql`
			alter table run_message
			add column conversation text not null default 'memory'`
	}
	if (!columns('run').has('conversation')) {
		sql`alter table run add column conversation text`
	}
	sql`
		update run set conversation = coalesce('thread:' || thread, ${MAIN_RUN})
		where conversation is null`
	sql`update edit_log set run = ${MAIN_RUN} where run is null`
	sql`
		update edit_log set run = 'thread:' || run
		where run != ${MAIN_RUN} and run not like 'thread:%'`
	if (columns('main_run').size) {
		sql`
			insert or ignore into conversation_run (agent, conversation, at)
			select agent, ${MAIN_RUN}, at from main_run`
		sql`drop table main_run`
	}
	sql`
		insert or ignore into conversation_run (agent, conversation, at)
		select thread_with, 'thread:' || id, thread_run_at from message
		where thread_run_at is not null and thread_with is not null`
	sql`update message set thread_run_at = null where thread_run_at is not null`
	sql`drop index if exists message_thread_run`
}

// Each shared room gets a conversation of its own. A note for the admin's
// change can then belong to one room (admin_change.place, null for the
// agent's own room and desk), and a side-thread remembers the conversation
// that asked, so the reply goes back there (message.thread_from, null for
// the asker's main one).
export function addConversationPlaces(
	sql: Sql,
	columns: (table: string) => Set<string>
) {
	if (!columns('admin_change').has('place')) {
		sql`alter table admin_change add column place text`
	}
	if (!columns('message').has('thread_from')) {
		sql`alter table message add column thread_from text`
	}
}
