import { defineTool } from '@flue/runtime'
import { env } from 'cloudflare:workers'
import * as v from 'valibot'
import { withReader } from '../../worker/data'
import { describeDatabase } from '../../worker/crew/describe'
import {
	activityBetween,
	QueryRejectedError,
	runReadOnlyQuery,
} from '../../worker/crew/queries'
import type { DataNeed } from '../../worker/crew/project-data'
import type { RunKey } from '../../worker/crew/runs'
import { roomFor } from '../crew'

const Timestamp = v.pipe(
	v.string(),
	v.check((value) => !Number.isNaN(Date.parse(value)), 'Use an ISO 8601 time')
)

const Project = { project: v.optional(v.pipe(v.string(), v.maxLength(40))) }
const PROJECT =
	" `project` is a project's key; leave it out to use the project of the shared room you were woken in, or the only project with a reader."

// Postgres errors (a typo, a missing column) are for the model to read and
// fix, so pass the message through.
function failed(error: unknown): never {
	if (error instanceof QueryRejectedError) throw error
	throw new Error(
		`The query failed: ${error instanceof Error ? error.message : String(error)}`,
		{ cause: error }
	)
}

// The database tools. An agent module cannot wait on the room, so the tools
// are defined before the readers are known, and each call asks the room
// which project and binding it reads. A call that names no project reads the
// project whose room the run is in, or whose room the message that woke the
// run (`messageId`) was written in.
export function databaseTools(messageId: string | null, run: RunKey) {
	async function target(input: { project?: string }, need: DataNeed) {
		const found = await (
			await roomFor()
		).dataTarget(input, messageId, need, run)
		if (!found.ok) throw new Error(found.error)
		return found.at
	}

	const activity = defineTool({
		name: 'activity_between',
		description:
			"What happened in a project's app between two times: signups (and whether each picked a username), reviews and each reviewer, new decks, phrases added to decks, and library and chat counts. These queries were written for one schema, and your <crew-context> says which projects they fit; for any other, use describe_database and run_sql. Times are ISO 8601 in UTC; the window includes `since` and excludes `until`." +
			PROJECT,
		input: v.object({ since: Timestamp, until: Timestamp, ...Project }),
		annotations: { readOnlyHint: true },
		timeoutMs: 30_000,
		async run({ data }) {
			const at = await target(data, 'activity')
			const result = await withReader(env, at.binding, 20_000, (sql) =>
				activityBetween(sql, data.since, data.until)
			)
			return JSON.stringify({ project: at.project, ...result })
		},
	})

	const runSql = defineTool({
		name: 'run_sql',
		description:
			"Run one read-only SELECT against a project's database, as a role that cannot write. 8-second timeout, at most 200 rows. Keep queries small and aggregate where you can." +
			PROJECT,
		input: v.object({ query: v.pipe(v.string(), v.minLength(1)), ...Project }),
		annotations: { readOnlyHint: true },
		timeoutMs: 30_000,
		async run({ data }) {
			const at = await target(data, 'sql')
			try {
				const rows = await withReader(env, at.binding, 20_000, (sql) =>
					runReadOnlyQuery(sql, data.query)
				)
				return `${at.project}'s database: ${rows}`
			} catch (error) {
				failed(error)
			}
		},
	})

	const describe = defineTool({
		name: 'describe_database',
		description:
			"What a project's database holds, from its catalog: the admin's notes on it, then every table and view you can read, with the columns you can read and their types, and how many columns are hidden from you. Give `table` (a name, or schema.name) for one table's columns in full, with comments and foreign keys." +
			PROJECT,
		input: v.object({
			table: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(130))),
			...Project,
		}),
		annotations: { readOnlyHint: true },
		timeoutMs: 30_000,
		async run({ data }) {
			const at = await target(data, 'sql')
			const notes = data.table
				? ''
				: ((await (await roomFor()).projectData()).find(
						(reader) => reader.project === at.project
					)?.notes ?? '')
			try {
				const catalog = await withReader(env, at.binding, 20_000, (sql) =>
					describeDatabase(sql, data.table ?? null)
				)
				return [
					`# ${at.project}'s database`,
					notes ? `## The admin's notes\n\n${notes}` : '',
					data.table ? catalog : `## What you can read\n\n${catalog}`,
				]
					.filter(Boolean)
					.join('\n\n')
			} catch (error) {
				failed(error)
			}
		},
	})

	return [activity, runSql, describe]
}

export const DATABASE_NOTES = `## Each project's database (Postgres, read-only)

Your <crew-context> says, under each project, whether it has a database reader and whether activity_between fits its schema. Each reader is a role that cannot write, and some tables and columns are hidden from it.

Learn a database before you query it: describe_database lists what you can read, with the admin's notes on it, and describe_database with \`table\` shows one table in full. Keep what you learn in your memory (remember), such as which table holds what and what a column means, so later runs need not describe it again; forget a memory the schema has outgrown. A query that fails on a missing table or column means the schema changed: describe it again.`
