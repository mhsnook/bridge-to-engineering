import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { Sql } from './paintings'

// The room's own DDL for these tables, read from room.ts so a test never
// runs against a copy that drifted.
export function ritualRoom() {
	const source = readFileSync('worker/crew/room.ts', 'utf8')
	const table = (name: string) =>
		new RegExp(
			`create table if not exists ${name} \\([\\s\\S]*?\\n\\t\\t\\t\\);`
		).exec(source)?.[0] ?? ''
	const db = new DatabaseSync(':memory:')
	db.exec(`${table('ritual')}\n${table('parked_item')}`)
	const sql: Sql = <T>(
		strings: TemplateStringsArray,
		...values: Array<string | number | null>
	) => db.prepare(strings.join('?')).all(...values) as Array<T>
	return sql
}
