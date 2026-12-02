import {
	sameRepo,
	type GithubRepoType,
	type ProjectType,
} from '../../shared/crew'
import type { Sql } from './paintings'

// Which project each repository belongs to (the `project_repo` table). A
// repository belongs to one project at most, so a webhook delivery names
// its project by the repository it comes from. `checked_at` is when the
// room filled its copy of the repository from GitHub's API, once.

export type ProjectRepoType = GithubRepoType & { checkedAt: string | null }

// Every repository a project lists, oldest project first, each project's
// main repository first.
export const projectRepos = (sql: Sql): Array<ProjectRepoType> =>
	sql<GithubRepoType & { checked_at: string | null }>`
		select r.project, r.repo, r.checked_at from project_repo r
		join project p on p.key = r.project
		order by p.created_at, p.key, r.position`.map((row) => ({
		project: row.project,
		repo: row.repo,
		checkedAt: row.checked_at,
	}))

// The first of `repos` that another project already lists, or null.
export function repoTaken(sql: Sql, project: string, repos: Array<string>) {
	for (const repo of repos) {
		const taken = sql<GithubRepoType>`
			select project, repo from project_repo
			where repo = ${repo} and project != ${project}`[0]
		if (taken) return { project: taken.project, repo: taken.repo }
	}
	return null
}

// Gives `project` exactly `repos`, in order. A repository it no longer lists
// leaves the GitHub log with its items and builds; a new one starts empty,
// and the next hourly cron fills it from GitHub's API. Check repoTaken
// first: a repository another project lists stays that project's.
export function setProjectRepos(
	sql: Sql,
	project: string,
	repos: Array<string>
) {
	const listed = sql<{ repo: string }>`
		select repo from project_repo where project = ${project}`
	for (const { repo } of listed) {
		if (!repos.some((kept) => sameRepo(kept, repo))) {
			forgetRepo(sql, { project, repo })
		}
	}
	repos.forEach((repo, position) => {
		sql`
			insert into project_repo (repo, project, position)
			values (${repo}, ${project}, ${position})
			on conflict (repo) do update set
				repo = excluded.repo,
				position = excluded.position
			where project_repo.project = excluded.project`
	})
}

function forgetRepo(sql: Sql, at: GithubRepoType) {
	sql`delete from project_repo where project = ${at.project} and repo = ${at.repo}`
	sql`delete from github_item where project = ${at.project} and repo = ${at.repo}`
	sql`delete from github_deploy where project = ${at.project} and repo = ${at.repo}`
}

export function forgetProjectRepos(sql: Sql, project: string) {
	sql`delete from project_repo where project = ${project}`
	sql`delete from github_item where project = ${project}`
	sql`delete from github_deploy where project = ${project}`
}

export function markRepoChecked(sql: Sql, at: GithubRepoType, when: string) {
	sql`
		update project_repo set checked_at = ${when}
		where project = ${at.project} and repo = ${at.repo}`
}

// The room's migration to a GitHub log keyed by project and repository. A
// project held one `repo`, and the log held the oldest such project's
// repository alone, keyed by issue number, so every row it has is that
// project's. `checkedAt` is when that repository was filled from GitHub's
// API. Safe to run twice.
export function keyGithubLogByProject(
	sql: Sql,
	columns: (table: string) => Set<string>,
	checkedAt: string | null
) {
	const owner = columns('project').has('repo')
		? sql<{ key: string; repo: string }>`
				select key, repo from project where repo is not null
				order by created_at, key limit 1`[0]
		: undefined
	if (!columns('github_item').has('project')) {
		// Left by an attempt that stopped before its rename.
		sql`drop table if exists github_item_by_project`
		sql`
			create table github_item_by_project (
				project text not null,
				repo text not null collate nocase,
				number integer not null,
				kind text not null,
				title text not null,
				url text not null,
				labels text not null default '[]',
				milestone text,
				state text not null,
				updated_at text not null,
				closed_at text,
				primary key (project, repo, number)
			)`
		if (owner) {
			sql`
				insert into github_item_by_project
					(project, repo, number, kind, title, url, labels, milestone, state, updated_at, closed_at)
				select ${owner.key}, ${owner.repo}, number, kind, title, url, labels, milestone, state, updated_at, closed_at
				from github_item`
		}
		sql`drop table github_item`
		sql`alter table github_item_by_project rename to github_item`
	}
	if (!columns('github_deploy').has('project')) {
		sql`drop table if exists github_deploy_by_project`
		sql`
			create table github_deploy_by_project (
				project text not null,
				repo text not null collate nocase,
				worker text not null,
				sha text not null,
				outcome text not null,
				built_at text not null,
				ran_at text not null,
				live_at text,
				url text not null,
				primary key (project, repo, worker, sha)
			)`
		if (owner) {
			sql`
				insert into github_deploy_by_project
					(project, repo, worker, sha, outcome, built_at, ran_at, live_at, url)
				select ${owner.key}, ${owner.repo}, worker, sha, outcome, built_at, ran_at, live_at, url
				from github_deploy`
		}
		sql`drop table github_deploy`
		sql`alter table github_deploy_by_project rename to github_deploy`
	}
	if (columns('project').has('repo')) {
		sql`
			insert or ignore into project_repo (repo, project, position)
			select repo, key, 0 from project where repo is not null
			order by created_at, key`
		if (owner && checkedAt) {
			markRepoChecked(sql, { project: owner.key, repo: owner.repo }, checkedAt)
		}
		sql`alter table project drop column repo`
	}
}

// ---- Which repository a GitHub tool works on ------------------------------

type Listed = Pick<ProjectType, 'key' | 'name' | 'repos'>

// "sunlo (mhsnook/sunlo); scenetest (mhsnook/scenetest, mhsnook/scenetest-cli)"
export const repoList = (projects: Array<Listed>) =>
	projects
		.filter((project) => project.repos.length)
		.map((project) => `${project.key} (${project.repos.join(', ')})`)
		.join('; ')

// The repository a GitHub tool call means. `repo` names one outright;
// `project` names a project, whose only repository it is. Without either,
// it is the project of the room the run was woken in (`wokenIn`, a
// project's key), else the only project with a repository. A project with
// several repositories needs `repo`, so a write never lands on a guess.
export function resolveGithubTarget(
	projects: Array<Listed>,
	input: { project?: string; repo?: string },
	wokenIn: string | null
): { ok: true; at: GithubRepoType } | { ok: false; error: string } {
	const withRepos = projects.filter((project) => project.repos.length)
	if (!withRepos.length) {
		return { ok: false, error: 'No project has a repository yet.' }
	}
	const listing = `The projects and their repositories: ${repoList(projects)}.`
	if (input.repo) {
		const repo = input.repo
		const owner = withRepos.find((project) =>
			project.repos.some((listed) => sameRepo(listed, repo))
		)
		if (!owner) {
			return { ok: false, error: `No project lists ${repo}. ${listing}` }
		}
		if (input.project && input.project !== owner.key) {
			return {
				ok: false,
				error: `${repo} is ${owner.key}'s, not ${input.project}'s. ${listing}`,
			}
		}
		return {
			ok: true,
			at: {
				project: owner.key,
				repo: owner.repos.find((listed) => sameRepo(listed, repo)) ?? repo,
			},
		}
	}
	const key =
		input.project ??
		(wokenIn && withRepos.some((project) => project.key === wokenIn)
			? wokenIn
			: withRepos.length === 1
				? withRepos[0].key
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
	if (!project.repos.length) {
		return {
			ok: false,
			error: `${project.name} has no repository yet. ${listing}`,
		}
	}
	if (project.repos.length > 1) {
		return {
			ok: false,
			error: `${project.name} has several repositories: ${project.repos.join(', ')}. Say which with \`repo\`.`,
		}
	}
	return { ok: true, at: { project: project.key, repo: project.repos[0] } }
}
