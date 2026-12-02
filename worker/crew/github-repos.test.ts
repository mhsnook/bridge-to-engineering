import { describe, expect, it } from 'vitest'
import { columnsOf, room } from './github-log.fixture'
import {
	githubItems,
	githubDeploys,
	writeGithubDeploy,
	writeGithubItem,
} from './github-log'
import {
	forgetProjectRepos,
	keyGithubLogByProject,
	projectRepos,
	repoTaken,
	resolveGithubTarget,
	setProjectRepos,
} from './github-repos'
import type { Sql } from './paintings'

const SHA = 'a'.repeat(40)
const NOW = Date.parse('2026-11-01T12:00:00Z')

// A room as production has it before the migration: two projects, the
// older with a repository, and a GitHub log of that repository alone.
const seedOldRoom = (sql: Sql) => {
	sql`
		insert into project (key, name, repo, url, created_at) values
		('notes', 'Notes', null, null, '2026-01-01T00:00:00Z'),
		('sunlo', 'Sunlo', 'mhsnook/sunlo', 'https://sunlo.app', '2026-02-01T00:00:00Z'),
		('scenetest', 'Scenetest', 'mhsnook/scenetest', null, '2026-03-01T00:00:00Z')`
	sql`
		insert into github_item (number, kind, title, url, state, updated_at)
		values (851, 'issue', 'Onboarding asks twice',
			'https://github.com/mhsnook/sunlo/issues/851', 'open', '2026-10-30T10:00:00Z')`
	sql`
		insert into github_deploy (worker, sha, outcome, built_at, ran_at, url)
		values ('sunlo', ${SHA}, 'deployed', '2026-10-31T10:00:00Z',
			'2026-10-31T10:00:00Z', 'https://github.com/mhsnook/sunlo/runs/1')`
}

const addProject = (sql: Sql, key: string, at: string) =>
	sql`insert into project (key, name, created_at) values (${key}, ${key}, ${at})`

describe('keyGithubLogByProject', () => {
	it('gives the old log to the oldest project with a repository', () => {
		const sql = room(seedOldRoom)
		expect(githubItems(sql, NOW)).toMatchObject([
			{ project: 'sunlo', repo: 'mhsnook/sunlo', number: 851 },
		])
		expect(githubDeploys(sql)).toMatchObject([
			{ project: 'sunlo', repo: 'mhsnook/sunlo', worker: 'sunlo', sha: SHA },
		])
	})

	it("moves each project's repository into project_repo", () => {
		const sql = room(seedOldRoom)
		expect(columnsOf(sql)('project').has('repo')).toBe(false)
		expect(projectRepos(sql)).toEqual([
			{ project: 'sunlo', repo: 'mhsnook/sunlo', checkedAt: null },
			{ project: 'scenetest', repo: 'mhsnook/scenetest', checkedAt: null },
		])
	})

	it('keeps that the old repository was filled from the API', () => {
		const sql = room((sql) => {
			seedOldRoom(sql)
			keyGithubLogByProject(sql, columnsOf(sql), '2026-10-01T00:00:00Z')
		})
		expect(projectRepos(sql).map((at) => at.checkedAt)).toEqual([
			'2026-10-01T00:00:00Z',
			null,
		])
	})

	it('is safe to run twice', () => {
		const sql = room(seedOldRoom)
		keyGithubLogByProject(sql, columnsOf(sql), '2026-10-01T00:00:00Z')
		expect(githubItems(sql, NOW)).toHaveLength(1)
		expect(projectRepos(sql)).toHaveLength(2)
	})

	it('finishes after an attempt that stopped before its rename', () => {
		const sql = room((sql) => {
			seedOldRoom(sql)
			sql`create table github_item_by_project (project text)`
			sql`create table github_deploy_by_project (project text)`
		})
		expect(githubItems(sql, NOW)).toHaveLength(1)
		expect(githubDeploys(sql)).toHaveLength(1)
	})

	it('finishes after an attempt that dropped the old tables', () => {
		// The create block made github_item and github_deploy again, empty and
		// in their first shape; the half-built tables hold the rows.
		const sql = room((sql) => {
			seedOldRoom(sql)
			sql`delete from github_item`
			sql`delete from github_deploy`
			sql`
				create table github_item_by_project (
					project text not null, repo text not null, number integer not null,
					primary key (project, repo, number))`
			sql`insert into github_item_by_project values ('sunlo', 'mhsnook/sunlo', 851)`
			sql`create table github_deploy_by_project (project text)`
		})
		const columns = columnsOf(sql)
		expect(columns('github_item').has('project')).toBe(true)
		expect(columns('github_deploy').has('project')).toBe(true)
		expect(columns('project').has('repo')).toBe(false)
		expect(
			sql`select name from sqlite_master where name like '%_by_project'`
		).toEqual([])
		// The log is a cache: the next backfill fills it again.
		expect(githubItems(sql, NOW)).toEqual([])
		expect(projectRepos(sql).map((at) => at.repo)).toEqual([
			'mhsnook/sunlo',
			'mhsnook/scenetest',
		])
	})

	it('drops a log that no project had a repository for', () => {
		const sql = room((sql) => {
			sql`
				insert into github_item (number, kind, title, url, state, updated_at)
				values (1, 'issue', 'x', 'https://github.com/a/b/issues/1', 'open', '2026-10-30T10:00:00Z')`
		})
		expect(githubItems(sql, NOW)).toEqual([])
	})
})

const item = (project: string, repo: string, number: number) => ({
	project,
	repo,
	number,
	kind: 'issue' as const,
	title: `Issue ${number}`,
	url: `https://github.com/${repo}/issues/${number}`,
	labels: [],
	milestone: null,
	state: 'open' as const,
	updatedAt: '2026-10-30T10:00:00Z',
	closedAt: null,
})

describe("a project's repositories", () => {
	const withScenetest = () => {
		const sql = room()
		addProject(sql, 'sunlo', '2026-01-01T00:00:00Z')
		addProject(sql, 'scenetest', '2026-02-01T00:00:00Z')
		setProjectRepos(sql, 'sunlo', ['mhsnook/sunlo'])
		setProjectRepos(sql, 'scenetest', [
			'mhsnook/scenetest',
			'mhsnook/scenetest-cli',
		])
		return sql
	}

	it('lists them oldest project first, each main repository first', () => {
		expect(projectRepos(withScenetest()).map((at) => at.repo)).toEqual([
			'mhsnook/sunlo',
			'mhsnook/scenetest',
			'mhsnook/scenetest-cli',
		])
	})

	it('keeps the same number apart in two repositories', () => {
		const sql = withScenetest()
		writeGithubItem(sql, item('sunlo', 'mhsnook/sunlo', 12))
		writeGithubItem(sql, item('scenetest', 'mhsnook/scenetest-cli', 12))
		expect(
			githubItems(sql, NOW).map((row) => `${row.repo}#${row.number}`)
		).toEqual(['mhsnook/scenetest-cli#12', 'mhsnook/sunlo#12'])
	})

	it("forgets a repository's log when its project stops listing it", () => {
		const sql = withScenetest()
		writeGithubItem(sql, item('scenetest', 'mhsnook/scenetest', 1))
		writeGithubItem(sql, item('scenetest', 'mhsnook/scenetest-cli', 2))
		writeGithubDeploy(sql, {
			project: 'scenetest',
			repo: 'mhsnook/scenetest-cli',
			worker: 'cli',
			sha: SHA,
			outcome: 'deployed',
			builtAt: '2026-10-31T10:00:00Z',
			url: 'https://github.com/mhsnook/scenetest-cli/runs/1',
		})
		setProjectRepos(sql, 'scenetest', ['mhsnook/scenetest'])
		expect(githubItems(sql, NOW).map((row) => row.number)).toEqual([1])
		expect(githubDeploys(sql)).toEqual([])
	})

	it('reorders and respells without forgetting', () => {
		const sql = withScenetest()
		writeGithubItem(sql, item('scenetest', 'mhsnook/scenetest', 1))
		setProjectRepos(sql, 'scenetest', [
			'mhsnook/scenetest-cli',
			'MHSnook/Scenetest',
		])
		expect(
			projectRepos(sql)
				.filter((at) => at.project === 'scenetest')
				.map((at) => at.repo)
		).toEqual(['mhsnook/scenetest-cli', 'MHSnook/Scenetest'])
		expect(githubItems(sql, NOW)).toHaveLength(1)
	})

	it("finds a repository that is already another project's", () => {
		const sql = withScenetest()
		expect(repoTaken(sql, 'sunlo', ['mhsnook/sunlo'])).toBeNull()
		expect(repoTaken(sql, 'sunlo', ['MHSNOOK/scenetest-cli'])).toEqual({
			project: 'scenetest',
			repo: 'mhsnook/scenetest-cli',
		})
	})

	it("forgets all of a removed project's log", () => {
		const sql = withScenetest()
		writeGithubItem(sql, item('sunlo', 'mhsnook/sunlo', 1))
		writeGithubItem(sql, item('scenetest', 'mhsnook/scenetest', 2))
		forgetProjectRepos(sql, 'scenetest')
		expect(projectRepos(sql).map((at) => at.project)).toEqual(['sunlo'])
		expect(githubItems(sql, NOW).map((row) => row.project)).toEqual(['sunlo'])
	})
})

const sunlo = { key: 'sunlo', name: 'Sunlo', repos: ['mhsnook/sunlo'] }
const scenetest = {
	key: 'scenetest',
	name: 'Scenetest',
	repos: ['mhsnook/scenetest', 'mhsnook/scenetest-cli'],
}
const notes = { key: 'notes', name: 'Notes', repos: [] }
const projects = [sunlo, scenetest, notes]
const target = (
	input: { project?: string; repo?: string },
	wokenIn: string | null = null,
	list = projects
) => resolveGithubTarget(list, input, wokenIn)

describe('resolveGithubTarget', () => {
	it('takes the project of the room that woke the run', () => {
		expect(target({}, 'sunlo')).toEqual({
			ok: true,
			at: { project: 'sunlo', repo: 'mhsnook/sunlo' },
		})
	})

	it('takes the only project with a repository', () => {
		expect(target({}, null, [sunlo, notes])).toEqual({
			ok: true,
			at: { project: 'sunlo', repo: 'mhsnook/sunlo' },
		})
	})

	it('asks for a project when nothing settles it', () => {
		const found = target({})
		expect(found.ok).toBe(false)
		expect(!found.ok && found.error).toContain(
			'sunlo (mhsnook/sunlo); scenetest (mhsnook/scenetest, mhsnook/scenetest-cli)'
		)
		expect(target({}, 'notes').ok).toBe(false)
	})

	it('asks which repository of a project with several', () => {
		const found = target({}, 'scenetest')
		expect(!found.ok && found.error).toContain('Say which with `repo`')
		expect(target({ repo: 'mhsnook/scenetest-cli' }, 'scenetest')).toEqual({
			ok: true,
			at: { project: 'scenetest', repo: 'mhsnook/scenetest-cli' },
		})
	})

	it("finds a repository's project, in the project's spelling", () => {
		expect(target({ repo: 'MHSNOOK/SUNLO' }, 'scenetest')).toEqual({
			ok: true,
			at: { project: 'sunlo', repo: 'mhsnook/sunlo' },
		})
	})

	it("refuses a repository no project lists, or another project's", () => {
		expect(target({ repo: 'someone/else' }).ok).toBe(false)
		const found = target({ project: 'sunlo', repo: 'mhsnook/scenetest' })
		expect(!found.ok && found.error).toContain("scenetest's, not sunlo's")
	})

	it('refuses an unknown project, and one with no repository', () => {
		expect(!target({ project: 'nope' }).ok).toBe(true)
		const found = target({ project: 'notes' })
		expect(!found.ok && found.error).toContain('Notes has no repository yet')
		expect(target({}, null, [notes])).toEqual({
			ok: false,
			error: 'No project has a repository yet.',
		})
	})
})
