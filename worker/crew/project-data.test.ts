import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import {
	connectSeededProject,
	databaseLine,
	forgetProjectData,
	readProjectData,
	resolveDataTarget,
	setProjectData,
} from './project-data'
import type { Sql } from './paintings'
import type { ProjectDataType } from '../../shared/project-data'

const AT = '2026-12-01T00:00:00Z'

// The two tables these read, as the room creates them.
function room() {
	const db = new DatabaseSync(':memory:')
	db.exec(`
		create table project (
			key text primary key, name text not null, url text,
			description text not null default '', created_at text not null
		);
		create table project_data (
			project text primary key, kind text not null, binding text not null,
			activity_queries integer not null default 0,
			notes text not null default '', updated_at text not null
		);
	`)
	const sql: Sql = <T>(
		strings: TemplateStringsArray,
		...values: Array<string | number | null>
	) => db.prepare(strings.join('?')).all(...values) as Array<T>
	const add = (key: string, at: string) =>
		sql`insert into project (key, name, created_at) values (${key}, ${key.toUpperCase()}, ${at})`
	add('sunlo', '2026-01-01T00:00:00Z')
	add('scenetest', '2026-02-01T00:00:00Z')
	add('notes', '2026-03-01T00:00:00Z')
	return sql
}

const input = (binding: string, activityQueries = false) => ({
	connection: { kind: 'hyperdrive' as const, binding },
	activityQueries,
	notes: '',
})

describe('connectSeededProject', () => {
	it('gives the seeded project the one binding, with the activity queries and the old notes', () => {
		const sql = room()
		connectSeededProject(sql, AT)
		connectSeededProject(sql, AT)
		const readers = readProjectData(sql, ['HYPERDRIVE'])
		expect(readers).toEqual([
			{
				project: 'sunlo',
				connection: { kind: 'hyperdrive', binding: 'HYPERDRIVE' },
				activityQueries: true,
				notes: expect.stringContaining('admin.user_account') as string,
				connected: true,
				updatedAt: AT,
			},
		])
	})

	it('connects nothing in a room whose admin removed that project', () => {
		const sql = room()
		sql`delete from project where key = 'sunlo'`
		connectSeededProject(sql, AT)
		expect(readProjectData(sql, ['HYPERDRIVE'])).toEqual([])
	})

	it('leaves a reader the admin already set alone', () => {
		const sql = room()
		setProjectData(
			sql,
			'sunlo',
			input('HYPERDRIVE_SUNLO'),
			['HYPERDRIVE_SUNLO'],
			AT
		)
		connectSeededProject(sql, AT)
		expect(readProjectData(sql, ['HYPERDRIVE_SUNLO'])).toMatchObject([
			{ connection: { binding: 'HYPERDRIVE_SUNLO' }, activityQueries: false },
		])
	})
})

describe('setProjectData', () => {
	it('refuses a binding the Worker does not have', () => {
		const sql = room()
		expect(
			setProjectData(sql, 'sunlo', input('HYPERDRIVE_X'), ['HYPERDRIVE'], AT)
		).toMatchObject({ ok: false, status: 400 })
		expect(readProjectData(sql, ['HYPERDRIVE'])).toEqual([])
	})

	it('refuses a project the room does not have', () => {
		expect(
			setProjectData(room(), 'gone', input('HYPERDRIVE'), ['HYPERDRIVE'], AT)
		).toMatchObject({ ok: false, status: 404 })
	})

	it("refuses another project's binding", () => {
		const sql = room()
		setProjectData(sql, 'sunlo', input('HYPERDRIVE'), ['HYPERDRIVE'], AT)
		expect(
			setProjectData(sql, 'scenetest', input('HYPERDRIVE'), ['HYPERDRIVE'], AT)
		).toEqual({
			ok: false,
			status: 409,
			error:
				"HYPERDRIVE is sunlo's reader. A binding reads one project's database.",
		})
	})

	it('replaces a reader in place', () => {
		const sql = room()
		const bindings = ['HYPERDRIVE', 'HYPERDRIVE_SUNLO']
		setProjectData(sql, 'sunlo', input('HYPERDRIVE', true), bindings, AT)
		expect(
			setProjectData(
				sql,
				'sunlo',
				{ ...input('HYPERDRIVE_SUNLO'), notes: 'Two cards a phrase.' },
				bindings,
				'2026-12-02T00:00:00Z'
			)
		).toEqual({ ok: true })
		expect(readProjectData(sql, bindings)).toMatchObject([
			{
				connection: { binding: 'HYPERDRIVE_SUNLO' },
				activityQueries: false,
				notes: 'Two cards a phrase.',
				updatedAt: '2026-12-02T00:00:00Z',
			},
		])
	})
})

describe('readProjectData', () => {
	it("marks a reader whose binding left the Worker, in the projects' order", () => {
		const sql = room()
		const bindings = ['HYPERDRIVE', 'HYPERDRIVE_NOTES']
		setProjectData(sql, 'notes', input('HYPERDRIVE_NOTES'), bindings, AT)
		setProjectData(sql, 'sunlo', input('HYPERDRIVE'), bindings, AT)
		expect(
			readProjectData(sql, ['HYPERDRIVE']).map((reader) => [
				reader.project,
				reader.connected,
			])
		).toEqual([
			['sunlo', true],
			['notes', false],
		])
	})

	it('drops a row whose binding breaks the pattern, and one for a project that is gone', () => {
		const sql = room()
		sql`
			insert into project_data (project, kind, binding, updated_at) values
			('sunlo', 'hyperdrive', 'GITHUB_APP_PRIVATE_KEY', ${AT}),
			('scenetest', 'url', 'HYPERDRIVE', ${AT}),
			('gone', 'hyperdrive', 'HYPERDRIVE', ${AT})`
		expect(
			readProjectData(sql, ['HYPERDRIVE', 'GITHUB_APP_PRIVATE_KEY'])
		).toEqual([])
	})

	it('forgets a reader', () => {
		const sql = room()
		setProjectData(sql, 'sunlo', input('HYPERDRIVE'), ['HYPERDRIVE'], AT)
		expect(forgetProjectData(sql, 'sunlo')).toBe(true)
		expect(forgetProjectData(sql, 'sunlo')).toBe(false)
		expect(readProjectData(sql, ['HYPERDRIVE'])).toEqual([])
	})
})

const reader = (
	project: string,
	binding: string,
	options: Partial<ProjectDataType> = {}
): ProjectDataType => ({
	project,
	connection: { kind: 'hyperdrive', binding },
	activityQueries: false,
	notes: '',
	connected: true,
	updatedAt: AT,
	...options,
})

const projects = [
	{ key: 'sunlo', name: 'Sunlo' },
	{ key: 'scenetest', name: 'Scenetest' },
	{ key: 'notes', name: 'Notes' },
]
const readers = [
	reader('sunlo', 'HYPERDRIVE', { activityQueries: true }),
	reader('scenetest', 'HYPERDRIVE_SCENETEST'),
	reader('notes', 'HYPERDRIVE_NOTES', { connected: false }),
]
const target = (
	input: { project?: string },
	wokenIn: string | null,
	need: 'sql' | 'activity' = 'sql',
	these = readers
) => resolveDataTarget(projects, these, input, wokenIn, need)

describe('resolveDataTarget', () => {
	it('reads the project a call names', () => {
		expect(target({ project: 'scenetest' }, 'sunlo')).toEqual({
			ok: true,
			at: { project: 'scenetest', binding: 'HYPERDRIVE_SCENETEST' },
		})
	})

	it('reads the project of the room that woke the run', () => {
		expect(target({}, 'scenetest')).toMatchObject({
			at: { project: 'scenetest' },
		})
	})

	it('asks which project when several have a reader, and lists them', () => {
		expect(target({}, null)).toEqual({
			ok: false,
			error:
				'Say which project with `project` (its key). The projects with a database reader: sunlo (Sunlo); scenetest (Scenetest).',
		})
	})

	it('reads the only project with a reader, from outside any project room', () => {
		expect(target({}, null, 'sql', readers.slice(1))).toEqual({
			ok: true,
			at: { project: 'scenetest', binding: 'HYPERDRIVE_SCENETEST' },
		})
	})

	it("never reads another project's database for a project room's run", () => {
		expect(target({}, 'notes', 'sql', readers.slice(1))).toMatchObject({
			ok: false,
			error: expect.stringContaining(
				"Notes's database reader names HYPERDRIVE_NOTES"
			) as string,
		})
		expect(target({}, 'notes', 'sql', readers.slice(0, 2))).toMatchObject({
			ok: false,
			error: expect.stringContaining('Notes has no database reader.') as string,
		})
		expect(target({}, 'scenetest', 'activity')).toMatchObject({
			ok: false,
			error: expect.stringContaining(
				"The activity queries do not fit Scenetest's database"
			) as string,
		})
	})

	it('runs the activity queries only where they fit', () => {
		expect(target({}, 'sunlo', 'activity')).toMatchObject({
			ok: true,
			at: { project: 'sunlo' },
		})
		expect(target({ project: 'scenetest' }, null, 'activity')).toEqual({
			ok: false,
			error:
				"The activity queries do not fit Scenetest's database: use describe_database and run_sql. The projects with a database reader that the activity queries fit: sunlo (Sunlo).",
		})
	})

	it('says why a named project cannot be read', () => {
		expect(target({ project: 'notes' }, null)).toMatchObject({
			ok: false,
			error: expect.stringContaining(
				"Notes's database reader names HYPERDRIVE_NOTES, which this Worker does not have."
			) as string,
		})
		expect(target({ project: 'gone' }, null)).toMatchObject({
			ok: false,
			error: expect.stringContaining(
				'No project has the key "gone".'
			) as string,
		})
		expect(target({ project: 'notes' }, null, 'sql', [])).toEqual({
			ok: false,
			error:
				'No project has a database reader. The admin connects one on the Projects page.',
		})
	})
})

describe('databaseLine', () => {
	it('says what each project lets the crew ask', () => {
		expect(databaseLine(undefined)).toMatch(/^Database reader: none\./)
		expect(databaseLine(readers[0])).toContain(
			'activity_between fits its schema'
		)
		expect(databaseLine(readers[1])).toContain(
			'activity_between does not fit its schema'
		)
		expect(databaseLine(readers[2])).toContain('(HYPERDRIVE_NOTES) is missing')
	})
})
