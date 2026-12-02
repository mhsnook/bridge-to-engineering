import type { Sql } from 'postgres'
import { DATA_BINDING_PATTERN } from '../shared/project-data'
import { withSql } from './db'
import { peopleIndex, type People } from './crew/queries'
import type { PeopleIndex } from './crew/github'

const isHyperdrive = (value: unknown): value is Hyperdrive =>
	typeof value === 'object' &&
	value !== null &&
	typeof (value as { connectionString?: unknown }).connectionString === 'string'

// The Hyperdrive binding a project's reader names, or null. The name comes
// from the room, which only the admin writes, and is checked again here on
// every connection: it must match DATA_BINDING_PATTERN and be a Hyperdrive
// binding this Worker has, so no stored name can reach another binding or
// a secret.
export function hyperdriveOf(env: Env, binding: string): Hyperdrive | null {
	if (!DATA_BINDING_PATTERN.test(binding)) return null
	if (!Object.prototype.hasOwnProperty.call(env, binding)) return null
	const value: unknown = (env as unknown as Record<string, unknown>)[binding]
	return isHyperdrive(value) ? value : null
}

// Every binding a reader may name, in name order.
export const dataBindings = (env: Env) =>
	Object.keys(env)
		.filter((name) => hyperdriveOf(env, name))
		.sort()

// One connection through a reader's binding, for the length of `run`.
export function withReader<T>(
	env: Env,
	binding: string,
	ms: number,
	run: (sql: Sql) => Promise<T>
): Promise<T> {
	const hyperdrive = hyperdriveOf(env, binding)
	if (!hyperdrive) {
		return Promise.reject(
			new Error(`This Worker has no Hyperdrive binding named ${binding}.`)
		)
	}
	return withSql(hyperdrive, ms, run)
}

// Postgres's codes for a table that is not there, and one the role may not
// read: such a database holds no people this check can see.
const NO_PEOPLE_TABLE = new Set(['42P01', '42501'])

const noPeople = (): People => ({ usernames: [], uids: [] })

// Every username and user id in the projects' databases, for keeping them
// off public GitHub. A database without a readable public.user_profile adds
// nothing; any other failure fails the whole check, so a write is refused
// rather than let through unchecked.
export async function peopleOf(
	env: Env,
	readers: Array<{ binding: string; project: string }>
): Promise<PeopleIndex> {
	const found = await Promise.all(
		readers.map(({ binding }) =>
			withReader(env, binding, 10_000, peopleIndex).catch((error: unknown) => {
				const code = (error as { code?: unknown } | null)?.code
				if (typeof code === 'string' && NO_PEOPLE_TABLE.has(code)) {
					return noPeople()
				}
				throw error
			})
		)
	)
	const usernames = new Map<string, Array<string>>()
	found.forEach((people, at) => {
		const { project } = readers[at]
		for (const username of people.usernames) {
			const projects = usernames.get(username) ?? []
			if (!projects.includes(project)) projects.push(project)
			usernames.set(username, projects)
		}
	})
	return { usernames, uids: new Set(found.flatMap((people) => people.uids)) }
}
