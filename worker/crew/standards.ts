import {
	displayName,
	isCrewKey,
	type CrewKey,
	type ProjectType,
} from '../../shared/crew'
import {
	adoptionLabels,
	adoptionOf,
	plural,
	projectStanding,
	reviewOverdue,
	standingLine,
	untouched,
	StandardStatusSchema,
	AdoptionStateSchema,
	type AdoptionStateType,
	type AdoptionType,
	type StandardEditType,
	type StandardInputType,
	type StandardsType,
	type StandardType,
} from '../../shared/standards'
import type { Sql } from './paintings'

// The room's `standard` and `standard_adoption` tables. Adoption is keyed by
// standard and repository; a repository a project stops listing loses its
// rows (pruneAdoption), and a retired standard keeps them.

type StandardRow = {
	id: number
	name: string
	rule: string
	minimal: string
	fuller: string
	detect: string
	notes: string
	status: string
	why: string | null
	proposed_by: string | null
	sweep_agent: string | null
	sweep_at: string | null
	at: string
	updated_at: string
}

type AdoptionRow = {
	standard: number
	project: string
	repo: string
	state: string
	note: string
	review_at: string | null
	by: string
	by_name: string
	at: string
}

const crewKeyOrNull = (key: string | null) =>
	key && isCrewKey(key) ? key : null

const toStandard = (row: StandardRow): StandardType => {
	const sweeper = crewKeyOrNull(row.sweep_agent)
	return {
		id: row.id,
		name: row.name,
		rule: row.rule,
		minimal: row.minimal,
		fuller: row.fuller,
		detect: row.detect,
		notes: row.notes,
		status: StandardStatusSchema.catch('in-force').parse(row.status),
		proposedBy: crewKeyOrNull(row.proposed_by),
		why: row.why,
		sweep:
			sweeper && row.sweep_at ? { agent: sweeper, at: row.sweep_at } : null,
		at: row.at,
		updatedAt: row.updated_at,
	}
}

const toAdoption = (row: AdoptionRow): AdoptionType => ({
	standard: row.standard,
	project: row.project,
	repo: row.repo,
	state: AdoptionStateSchema.catch('not-yet').parse(row.state),
	note: row.note,
	reviewAt: row.review_at,
	by: row.by,
	byName: row.by_name,
	at: row.at,
})

export function readStandards(sql: Sql): StandardsType {
	return {
		standards: sql<StandardRow>`
			select * from standard where status != 'dropped' order by id`.map(
			toStandard
		),
		adoption: sql<AdoptionRow>`
			select * from standard_adoption order by standard, project, repo`.map(
			toAdoption
		),
	}
}

export function standardById(sql: Sql, id: number) {
	const row = sql<StandardRow>`select * from standard where id = ${id}`[0]
	return row ? toStandard(row) : null
}

// A standard as an agent names it: its id, or its name in any case. A
// dropped proposal is no standard.
export function findStandard(sql: Sql, ref: string | number) {
	const id = typeof ref === 'number' ? ref : Number(ref.trim())
	const byId = Number.isInteger(id)
		? sql<StandardRow>`
				select * from standard where id = ${id} and status != 'dropped'`[0]
		: undefined
	const row =
		byId ??
		sql<StandardRow>`
			select * from standard
			where name = ${String(ref).trim()} collate nocase and status != 'dropped'`[0]
	return row ? toStandard(row) : null
}

// The error for a name another standard holds, or null. A proposal holds
// its name while its card waits.
function nameTaken(sql: Sql, name: string, except: number | null) {
	const taken = sql<Pick<StandardRow, 'name' | 'status' | 'proposed_by'>>`
		select name, status, proposed_by from standard
		where name = ${name} collate nocase and status != 'dropped'
			and id is not ${except}`[0]
	if (!taken) return null
	const by = crewKeyOrNull(taken.proposed_by)
	return taken.status === 'proposed'
		? `${by ? displayName(by) : 'An agent'} proposed a standard named "${taken.name}": keep it or drop it on its card${by ? ` in ${displayName(by)}'s room` : ''} first`
		: `A standard is already named "${taken.name}"`
}

// The admin's standard is in force at once; an agent's waits on its card.
export function addStandard(
	sql: Sql,
	input: Required<StandardInputType>,
	at: string,
	proposal: { by: CrewKey; why: string } | null = null
): { id: number } | { error: string } {
	const taken = nameTaken(sql, input.name, null)
	if (taken) return { error: taken }
	const [row] = sql<{ id: number }>`
		insert into standard
			(name, rule, minimal, fuller, detect, status, why, proposed_by, at, updated_at)
		values (${input.name}, ${input.rule}, ${input.minimal}, ${input.fuller},
			${input.detect}, ${proposal ? 'proposed' : 'in-force'}, ${proposal?.why ?? null},
			${proposal?.by ?? null}, ${at}, ${at})
		returning id`
	return { id: row.id }
}

// A proposal is answered on its card, so the admin edits only a standard
// that is in force or retired.
export function editStandard(
	sql: Sql,
	id: number,
	edit: Omit<Required<StandardEditType>, 'notes'> & { notes?: string },
	at: string
): { ok: true } | { error: string; status: 404 | 409 } {
	const standard = standardById(sql, id)
	if (!standard || standard.status === 'dropped') {
		return { error: 'No such standard', status: 404 }
	}
	if (standard.status === 'proposed') {
		return { error: 'Keep it or drop it on its card first', status: 409 }
	}
	const taken = nameTaken(sql, edit.name, id)
	if (taken) return { error: taken, status: 409 }
	sql`
		update standard set name = ${edit.name}, rule = ${edit.rule},
			minimal = ${edit.minimal}, fuller = ${edit.fuller}, detect = ${edit.detect},
			notes = coalesce(${edit.notes ?? null}, notes), status = ${edit.status},
			updated_at = ${at}
		where id = ${id}`
	return { ok: true }
}

// The admin's answer on a proposed standard's card. Only a proposal moves.
export function decideStandard(
	sql: Sql,
	id: number,
	keep: boolean,
	at: string
) {
	const standard = standardById(sql, id)
	if (standard?.status !== 'proposed') return false
	sql`
		update standard set status = ${keep ? 'in-force' : 'dropped'}, updated_at = ${at}
		where id = ${id}`
	return true
}

const bold = (title: string, body: string) =>
	body ? `**${title}**\n\n${body}` : ''

// The card that carries an agent's proposal to the admin.
export const proposalBody = (
	standard: Required<StandardInputType>,
	why: string
) =>
	[
		standard.rule,
		why,
		bold('How to detect the old pattern', standard.detect),
		bold('Minimal template', standard.minimal),
		bold('Fuller template', standard.fuller),
	]
		.filter(Boolean)
		.join('\n\n')

// An agent's notes from adopting a standard replace the ones before, so it
// rewrites them whole.
export function noteStandard(sql: Sql, id: number, notes: string, at: string) {
	const done = sql`
		update standard set notes = ${notes}, updated_at = ${at}
		where id = ${id} and status = 'in-force' returning id`
	return done.length > 0
}

export type AdoptionChange = {
	repo: string
	state: AdoptionStateType
	note: string
	reviewAt: string | null
}

export type AdoptionResult =
	| { ok: true; standard: StandardType; project: string; repo: string }
	| { ok: false; status: 403 | 404 | 409; error: string }

// Sets one repository's adoption. The repository must be one a project
// lists. An agent never sets `differs`, and never changes a repository the
// admin has signed off as differing: that sign-off is the admin's alone.
export function setAdoption(
	sql: Sql,
	id: number,
	change: AdoptionChange,
	who: { by: string; byName: string; admin: boolean },
	at: string
): AdoptionResult {
	const standard = standardById(sql, id)
	if (!standard || standard.status === 'dropped') {
		return { ok: false, status: 404, error: 'No such standard' }
	}
	if (standard.status !== 'in-force') {
		return {
			ok: false,
			status: 409,
			error:
				standard.status === 'retired'
					? `"${standard.name}" is retired, and its history stays as it is`
					: `"${standard.name}" is still a proposal`,
		}
	}
	const listed = sql<{ project: string; repo: string }>`
		select project, repo from project_repo where repo = ${change.repo}`[0]
	if (!listed) {
		return {
			ok: false,
			status: 404,
			error: `No project lists ${change.repo}`,
		}
	}
	if (!who.admin) {
		const current = sql<{ state: string }>`
			select state from standard_adoption
			where standard = ${id} and repo = ${listed.repo}`[0]
		if (change.state === 'differs' || current?.state === 'differs') {
			return {
				ok: false,
				status: 403,
				error:
					'Only the admin signs off on a repository that differs from a standard. Ask them, with your reason.',
			}
		}
	}
	sql`
		insert into standard_adoption
			(standard, project, repo, state, note, review_at, by, by_name, at)
		values (${id}, ${listed.project}, ${listed.repo}, ${change.state}, ${change.note},
			${change.state === 'differs' ? change.reviewAt : null}, ${who.by}, ${who.byName}, ${at})
		on conflict (standard, repo) do update set
			project = excluded.project, state = excluded.state, note = excluded.note,
			review_at = excluded.review_at, by = excluded.by, by_name = excluded.by_name,
			at = excluded.at`
	return { ok: true, standard, project: listed.project, repo: listed.repo }
}

// The receipt's line for an agent's adoption change.
export const adoptionEdit = (
	standard: Pick<StandardType, 'name'>,
	change: Pick<AdoptionChange, 'repo' | 'state' | 'note'>
) =>
	`set ${change.repo} to "${adoptionLabels[change.state].toLowerCase()}" on the standard "${standard.name}"${change.note ? ` (${change.note})` : ''}`

// Drops the rows of every repository no project lists now: after a project
// is removed or a repository taken off one.
export function pruneAdoption(sql: Sql) {
	return sql`
		delete from standard_adoption where not exists (
			select 1 from project_repo r
			where r.repo = standard_adoption.repo and r.project = standard_adoption.project)
		returning standard`.length
}

// The repositories of every project that a sweep has still to start on:
// not yet, with no note such as an issue drafted. Oldest project first.
export function reposToSweep(
	standard: Pick<StandardType, 'id'>,
	adoption: ReadonlyArray<AdoptionType>,
	projects: ReadonlyArray<Pick<ProjectType, 'repos'>>
) {
	return projects.flatMap((project) =>
		project.repos.filter((repo) =>
			untouched(adoptionOf(adoption, standard.id, repo))
		)
	)
}

export function assignSweep(sql: Sql, id: number, agent: CrewKey, at: string) {
	return (
		sql`
			update standard set sweep_agent = ${agent}, sweep_at = ${at}
			where id = ${id} and status = 'in-force' returning id`.length > 0
	)
}

// The to-do a sweep gives its agent, at most 200 characters like any other.
export function sweepTodo(
	standard: Pick<StandardType, 'id' | 'name'>,
	repos: ReadonlyArray<string>
) {
	const head = `Sweep the standard "${standard.name}" (read_standard ${standard.id}) across`
	const list = repos.join(', ')
	const full = `${head} ${list}`
	return full.length <= 200
		? full
		: `${head} ${plural(repos.length, 'repository', 'repositories')}`
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

const adoptionText = (row: AdoptionType | null, today: string) => {
	if (!row) return 'not yet'
	const label = adoptionLabels[row.state].toLowerCase()
	const note = row.note ? `: ${oneLine(row.note)}` : ''
	if (row.state !== 'differs') return `${label}${note}`
	const review = row.reviewAt
		? reviewOverdue(row, today)
			? `, review overdue since ${row.reviewAt}`
			: `, review on ${row.reviewAt}`
		: ''
	return `${label} with the admin's sign-off${review}${note}`
}

export type BriefedStandardsType = StandardsType & {
	projects: Array<Pick<ProjectType, 'key' | 'name' | 'repos'>>
	// YYYY-MM-DD, for overdue reviews.
	today: string
}

// The briefing's "Fleet standards" section. Every run reads it, so it holds
// a line per project, the standards of the project whose room woke the run,
// and the agent's own sweeps; read_standard has the rest.
export function standardsText(
	input: BriefedStandardsType,
	agent: CrewKey,
	wokenIn: string | null
) {
	const heading = '## Fleet standards'
	const inForce = input.standards.filter((s) => s.status === 'in-force')
	if (!inForce.length) {
		return `${heading}\n\nThe admin keeps no standards yet. Propose one with propose_standard when a practice should hold in every repository.`
	}
	const withRepos = input.projects.filter((project) => project.repos.length)
	const lines = withRepos.map(
		(project) =>
			`- ${project.name} (\`${project.key}\`): ${standingLine(projectStanding(inForce, input.adoption, project.repos, input.today))}.`
	)
	const here = withRepos.find((project) => project.key === wokenIn)
	const sweeps = inForce.flatMap((s) => {
		const repos = reposToSweep(s, input.adoption, input.projects)
		return s.sweep?.agent === agent && repos.length ? [{ ...s, repos }] : []
	})
	return [
		heading,
		`Practices the admin wants in every repository: ${plural(inForce.length, 'standard', 'standards')} in force. Each repository meets a standard, delegates it, differs from it with the admin's sign-off, or has not got to it yet. Read one in full with read_standard, and record where a repository stands with set_adoption.`,
		lines.join('\n') || 'No project lists a repository yet.',
		here
			? `This run was woken in ${here.name}'s room. The standards for its repositories:\n${inForce
					.map(
						(s) =>
							`- "${s.name}" (standard ${s.id}): ${oneLine(s.rule)} ${here.repos
								.map(
									(repo) =>
										`${repo}: ${adoptionText(adoptionOf(input.adoption, s.id, repo), input.today)}.`
								)
								.join(' ')}`
					)
					.join('\n')}`
			: '',
		sweeps.length
			? `The admin asked you to sweep these across the repositories (see "Sweeping a standard" in your instructions). The repositories nobody has started on yet:\n${sweeps
					.map(
						(s) => `- "${s.name}" (standard ${s.id}): ${s.repos.join(', ')}.`
					)
					.join('\n')}`
			: '',
	]
		.filter(Boolean)
		.join('\n\n')
}

const section = (title: string, body: string) =>
	`## ${title}\n\n${body.trim() || '(none written)'}`

// A standard in full, for read_standard.
export function standardText(
	standard: StandardType,
	adoption: ReadonlyArray<AdoptionType>,
	projects: ReadonlyArray<Pick<ProjectType, 'key' | 'name' | 'repos'>>,
	today: string
) {
	const status =
		standard.status === 'in-force'
			? 'in force'
			: standard.status === 'retired'
				? 'retired: kept as history, and no longer asked of any repository'
				: 'proposed: it counts only once the admin keeps it'
	const repos = projects.flatMap((project) =>
		project.repos.map((repo) => {
			const row = adoptionOf(adoption, standard.id, repo)
			const by = row ? ` (set by ${row.byName} on ${row.at.slice(0, 10)})` : ''
			return `- ${project.name} (\`${project.key}\`), ${repo}: ${adoptionText(row, today)}${by}`
		})
	)
	return [
		`# Standard ${standard.id}: "${standard.name}", ${status}`,
		`Rule: ${standard.rule}`,
		standard.sweep
			? `The admin asked ${displayName(standard.sweep.agent)} to sweep it across the repositories on ${standard.sweep.at.slice(0, 10)}.`
			: '',
		section('How to detect the old pattern', standard.detect),
		section('Minimal template', standard.minimal),
		section('Fuller template', standard.fuller),
		section('Notes from adopting it', standard.notes),
		section('Where each repository stands', repos.join('\n')),
	]
		.filter(Boolean)
		.join('\n\n')
}
