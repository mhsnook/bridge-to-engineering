import {
	DataConnectionSchema,
	hasActivity,
	readable,
	type ProjectDataInputType,
	type ProjectDataType,
} from '../../shared/project-data'
import type { ProjectType } from '../../shared/crew'
import type { Sql } from './paintings'

// Each project's database reader (the `project_data` table), which only the
// admin writes. `bindings` is what dataBindings() in worker/data.ts finds in
// the Worker's env: a reader whose binding is not among them is kept but
// not connected.

export type ProjectDataRow = {
	project: string
	kind: string
	binding: string
	activity_queries: number
	notes: string
	updated_at: string
}

export const toProjectData = (
	row: ProjectDataRow,
	bindings: ReadonlyArray<string>
): ProjectDataType | null => {
	const connection = DataConnectionSchema.safeParse({
		kind: row.kind,
		binding: row.binding,
	})
	if (!connection.success) return null
	return {
		project: row.project,
		connection: connection.data,
		activityQueries: !!row.activity_queries,
		notes: row.notes,
		connected: bindings.includes(connection.data.binding),
		updatedAt: row.updated_at,
	}
}

// Every project's reader, in the projects' order.
export function readProjectData(
	sql: Sql,
	bindings: ReadonlyArray<string>
): Array<ProjectDataType> {
	return sql<ProjectDataRow>`
		select d.* from project_data d
		join project p on p.key = d.project
		order by p.created_at, p.key`.flatMap(
		(row) => toProjectData(row, bindings) ?? []
	)
}

export function setProjectData(
	sql: Sql,
	project: string,
	input: ProjectDataInputType & { notes: string },
	bindings: ReadonlyArray<string>,
	at: string
): { ok: true } | { ok: false; status: 400 | 404 | 409; error: string } {
	if (!sql`select key from project where key = ${project}`.length) {
		return { ok: false, status: 404, error: 'No such project' }
	}
	const { binding } = input.connection
	if (!bindings.includes(binding)) {
		return {
			ok: false,
			status: 400,
			error: `This Worker has no Hyperdrive binding named ${binding}. Add it to wrangler.jsonc, at the top level and under previews, and deploy first.`,
		}
	}
	const taken = sql<{ project: string }>`
		select project from project_data
		where binding = ${binding} and project != ${project}`[0]
	if (taken) {
		return {
			ok: false,
			status: 409,
			error: `${binding} is ${taken.project}'s reader. A binding reads one project's database.`,
		}
	}
	sql`
		insert into project_data (project, kind, binding, activity_queries, notes, updated_at)
		values (${project}, ${input.connection.kind}, ${binding}, ${input.activityQueries ? 1 : 0}, ${input.notes}, ${at})
		on conflict (project) do update set
			kind = excluded.kind,
			binding = excluded.binding,
			activity_queries = excluded.activity_queries,
			notes = excluded.notes,
			updated_at = excluded.updated_at`
	return { ok: true }
}

export const forgetProjectData = (sql: Sql, project: string) =>
	sql`delete from project_data where project = ${project} returning project`
		.length > 0

// ---- Which project a database tool reads -----------------------------------

type Listed = Pick<ProjectType, 'key' | 'name'>

export type DataNeed = 'sql' | 'activity'

const can = (need: DataNeed) => (need === 'activity' ? hasActivity : readable)

// "sunlo (Sunlo); scenetest (Scenetest)", the projects that can answer `need`.
const readerList = (
	projects: Array<Listed>,
	readers: Array<ProjectDataType>,
	need: DataNeed
) =>
	projects
		.filter((project) =>
			can(need)(readers.find((reader) => reader.project === project.key))
		)
		.map((project) => `${project.key} (${project.name})`)
		.join('; ')

// The project a database tool call reads, and the binding it reads through.
// `project` names one outright. Without it, it is the project of the room
// the run was woken in (`wokenIn`, a project's key), else the only project
// with a reader. A run woken in a project's room never falls back to
// another project's database: rows read there would pass for that room's
// app. `need` is what the tool runs: activity_between needs a reader whose
// schema the activity queries fit.
export function resolveDataTarget(
	projects: Array<Listed>,
	readers: Array<ProjectDataType>,
	input: { project?: string },
	wokenIn: string | null,
	need: DataNeed
):
	| { ok: true; at: { project: string; binding: string } }
	| { ok: false; error: string } {
	const fits = can(need)
	const able = projects.filter((project) =>
		fits(readers.find((reader) => reader.project === project.key))
	)
	const what =
		need === 'activity'
			? 'database reader that the activity queries fit'
			: 'database reader'
	if (!able.length) {
		return {
			ok: false,
			error: `No project has a ${what}. The admin connects one on the Projects page.`,
		}
	}
	const listing = `The projects with a ${what}: ${readerList(projects, readers, need)}.`
	const key =
		input.project ??
		(wokenIn && projects.some((project) => project.key === wokenIn)
			? wokenIn
			: able.length === 1
				? able[0].key
				: null)
	if (!key) {
		return {
			ok: false,
			error: `Say which project with \`project\` (its key). ${listing}`,
		}
	}
	const project = projects.find((project) => project.key === key)
	if (!project) {
		return { ok: false, error: `No project has the key "${key}". ${listing}` }
	}
	const reader = readers.find((reader) => reader.project === key)
	if (!reader) {
		return { ok: false, error: `${project.name} has no ${what}. ${listing}` }
	}
	if (!reader.connected) {
		return {
			ok: false,
			error: `${project.name}'s database reader names ${reader.connection.binding}, which this Worker does not have. ${listing}`,
		}
	}
	if (!fits(reader)) {
		return {
			ok: false,
			error: `The activity queries do not fit ${project.name}'s database: use describe_database and run_sql. ${listing}`,
		}
	}
	return {
		ok: true,
		at: { project: key, binding: reader.connection.binding },
	}
}

// The line under each project in a briefing's "Projects" section, so every
// agent knows what it can ask of the project's data.
export function databaseLine(reader: ProjectDataType | undefined) {
	if (!reader) {
		return 'Database reader: none. Nobody on the crew can query its data until the admin connects one.'
	}
	if (!reader.connected) {
		return `Database reader: set up, but its binding (${reader.connection.binding}) is missing from the Worker, so nobody can query it until the admin fixes that.`
	}
	return `Database reader: yes, read-only. The crew's database tools can query it${reader.activityQueries ? ', and activity_between fits its schema' : '; activity_between does not fit its schema'}.`
}

// ---- The migration ---------------------------------------------------------

// What every database agent's instructions said about the one database,
// before each project kept its own notes. Shipped in a migration: never edit.
const SEEDED_NOTES = `- admin.user_account: id, email, created_at, last_sign_in_at. Use this view; auth.users is not readable.
- public.user_profile: uid, username, created_at, languages_known (jsonb). A null username means the person has not finished onboarding.
- public.user_deck: uid, lang (3-letter code), created_at, archived, daily_review_goal, learning_goal.
- public.user_card: uid, phrase_id, lang, status ('active' | 'learned' | 'skipped'), direction ('forward' | 'reverse'), created_at. Each phrase usually has two cards, one per direction.
- public.user_card_review: uid, phrase_id, lang, direction, score, created_at, day_session (the app's review day, which starts at 4am local time).
- public.user_review_session: uid, lang, day_session, created_at.
- public.phrase: id, text, lang, added_by, created_at, archived, draft. public.phrase_translation: id, phrase_id, text, lang, added_by, created_at.
- public.phrase_request: id, requester_uid, lang, prompt, created_at, deleted. public.request_comment: id, request_id, uid, content, created_at.
- public.phrase_playlist: id, uid, title, lang, created_at, deleted.
- public.chat_message: id, sender_uid, created_at. Message content is not readable.
- public.feedback: id, kind ('bug' | 'feature' | 'library'), lang, uid (null when the sender was signed out), created_at. You can count feedback but not read it: the rest of the table is hidden from you.
- public.language: lang, name.`

// The room read one database through the one HYPERDRIVE binding, and that
// database was the seeded project's (the seed migration's 'sunlo'). Safe to
// run twice, and a room whose admin removed that project gets no reader.
export function connectSeededProject(sql: Sql, at: string) {
	sql`
		insert or ignore into project_data (project, kind, binding, activity_queries, notes, updated_at)
		select key, 'hyperdrive', 'HYPERDRIVE', 1, ${SEEDED_NOTES}, ${at}
		from project where key = 'sunlo'`
}
