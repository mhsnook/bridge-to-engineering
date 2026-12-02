import { DatabaseSync } from 'node:sqlite'
import { keyGithubLogByProject } from './github-repos'
import type { Sql } from './paintings'

// The tables these read, as the room creates them, then migrates them.
export function room(seed?: (sql: Sql) => void) {
	const db = new DatabaseSync(':memory:')
	db.exec(`
		create table github_item (
			number integer primary key, kind text not null, title text not null,
			url text not null, labels text not null default '[]', milestone text,
			state text not null, updated_at text not null, closed_at text
		);
		create table project (
			key text primary key, name text not null, repo text, url text,
			description text not null default '', created_at text not null
		);
		create table project_repo (
			repo text primary key collate nocase, project text not null,
			position integer not null, checked_at text
		);
		create table github_delivery (id text primary key, at text not null);
		create table github_deploy (
			worker text not null, sha text not null, outcome text not null,
			built_at text not null, ran_at text not null, live_at text,
			url text not null,
			primary key (worker, sha)
		);
	`)
	const sql: Sql = <T>(
		strings: TemplateStringsArray,
		...values: Array<string | number | null>
	) => db.prepare(strings.join('?')).all(...values) as Array<T>
	seed?.(sql)
	keyGithubLogByProject(sql, columnsOf(sql), null)
	return sql
}

export const columnsOf = (sql: Sql) => (table: string) =>
	new Set(
		sql<{ name: string }>`select name from pragma_table_info(${table})`.map(
			(row) => row.name
		)
	)
