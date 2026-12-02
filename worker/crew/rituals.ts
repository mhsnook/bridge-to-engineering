import { isCrewKey, type CrewKey } from '../../shared/crew'
import {
	defaultRitual,
	defaultRituals,
	RitualTriggerSchema,
	type RitualInputType,
	type RitualTriggerType,
	type RitualType,
} from '../../shared/rituals'
import type { Sql } from './paintings'

type RitualRow = {
	key: string
	name: string
	trigger: string
	agent: string
	prompt: string | null
	prompt_at: string | null
	enabled: number
	project: string | null
}

// Null for a row whose trigger or agent this code no longer knows, so one
// stale row never breaks the list.
function toRitual(row: RitualRow): RitualType | null {
	const trigger = RitualTriggerSchema.safeParse(row.trigger)
	if (!trigger.success || !isCrewKey(row.agent)) return null
	const original = defaultRitual(row.key)?.prompt ?? null
	const prompt = row.prompt ?? original
	if (prompt === null) return null
	return {
		key: row.key,
		name: row.name,
		trigger: trigger.data,
		agent: row.agent,
		prompt,
		original,
		editedAt: row.prompt === null ? null : row.prompt_at,
		enabled: row.enabled === 1,
		project: row.project,
	}
}

// Each ritual in code gets its row once, so the admin's choices (on or
// off, a project) have somewhere to live. Its prompt stays null: the one in
// code.
export function seedRituals(sql: Sql, at: string) {
	for (const ritual of defaultRituals) {
		sql`
			insert or ignore into ritual (key, name, trigger, agent, prompt, enabled, project, updated_at)
			values (${ritual.key}, ${ritual.name}, ${ritual.trigger}, ${ritual.agent}, null, ${ritual.enabled ? 1 : 0}, null, ${at})`
	}
}

export const rituals = (sql: Sql): Array<RitualType> =>
	sql<RitualRow>`select * from ritual order by rowid`.flatMap(
		(row) => toRitual(row) ?? []
	)

export const ritual = (sql: Sql, key: string) =>
	rituals(sql).find((one) => one.key === key) ?? null

// The rituals that run for `trigger` in `project`, in order.
export const ritualsFor = (
	sql: Sql,
	trigger: RitualTriggerType,
	project: string
) =>
	rituals(sql).filter(
		(one) =>
			one.enabled &&
			one.trigger === trigger &&
			(one.project === null || one.project === project)
	)

// Saves the admin's change to a ritual. A prompt equal to the original is
// stored as the original, so the ritual keeps following the code. The
// ritual as it is now, or null when there is no such ritual.
export function setRitual(
	sql: Sql,
	key: string,
	input: RitualInputType,
	at: string
) {
	const before = ritual(sql, key)
	if (!before) return null
	if (input.prompt !== undefined) {
		const own = input.prompt === before.original ? null : input.prompt
		sql`
			update ritual set prompt = ${own}, prompt_at = ${own === null ? null : at}, updated_at = ${at}
			where key = ${key}`
	}
	if (input.enabled !== undefined) {
		sql`
			update ritual set enabled = ${input.enabled ? 1 : 0}, updated_at = ${at}
			where key = ${key}`
	}
	if (input.project !== undefined) {
		sql`
			update ritual set project = ${input.project}, updated_at = ${at}
			where key = ${key}`
	}
	return ritual(sql, key)
}

// What the agent that runs a ritual hears about the admin's change to it,
// or null for a change it need not hear about.
export function ritualChangeNote(
	before: RitualType,
	after: RitualType,
	projectName: (key: string) => string
): { agent: CrewKey; what: string } | null {
	const changes = [
		before.prompt !== after.prompt
			? after.editedAt
				? 'rewrote its prompt'
				: 'restored its original prompt'
			: null,
		before.enabled !== after.enabled
			? after.enabled
				? 'turned it on'
				: 'turned it off'
			: null,
		before.project !== after.project
			? after.project
				? `made it run for ${projectName(after.project)} only`
				: 'made it run for every project'
			: null,
	].filter(Boolean)
	if (!changes.length) return null
	return {
		agent: after.agent,
		what: `${changes.join(', and ')} on your ritual "${after.name}"`,
	}
}

// A removed project takes its parked items with it. A ritual that ran for
// it alone stops, and keeps no project the room no longer has.
export function forgetProjectRituals(sql: Sql, project: string) {
	sql`delete from parked_item where project = ${project}`
	sql`
		update ritual set project = null, enabled = 0
		where project = ${project}`
}
