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

// Each shared room gets a conversation of its own.
// - A message records the conversation that posted it (message.run, null
//   for posts from no run), so a card's answer and a side-thread's replies go
//   back there, and a run's outcome counts only its own posts.
// - A note for the admin's change records the conversation that should hear
//   it (admin_change.conversation, null for `memory`).
// - The cursors of the shared rooms go: `memory` read every shared room
//   before, so each shared room's new conversation starts from the room's
//   latest messages instead of the few since `memory` last read it.
export function addConversationKeys(
	sql: Sql,
	columns: (table: string) => Set<string>
) {
	if (!columns('admin_change').has('conversation')) {
		sql`alter table admin_change add column conversation text`
	}
	if (!columns('message').has('run')) {
		sql`alter table message add column run text`
	}
	sql`delete from cursor where place not like 'room:%'`
}

// A streamed reply can be in a thread in the agent's own room as well as in
// `memory`, so each turn records its conversation. Every turn before this
// was in `memory`. One added column, so running it again does nothing.
export function addTurnConversations(
	sql: Sql,
	columns: (table: string) => Set<string>
) {
	if (!columns('dm_turn').has('conversation')) {
		sql`
			alter table dm_turn
			add column conversation text not null default 'memory'`
	}
}
