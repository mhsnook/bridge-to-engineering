import { describe, expect, it, vi } from 'vitest'

const peopleIndex = vi.fn()
vi.mock('./crew/queries', () => ({ peopleIndex }))
const withSql = vi.fn(
	(hyperdrive: Hyperdrive, _ms: number, run: (sql: unknown) => unknown) =>
		run(hyperdrive.connectionString)
)
vi.mock('./db', () => ({ withSql }))

const { dataBindings, hyperdriveOf, peopleOf, withReader } =
	await import('./data')

const binding = (name: string) => ({ connectionString: `postgresql://${name}` })
const env = {
	HYPERDRIVE: binding('main'),
	HYPERDRIVE_SCENETEST: binding('scenetest'),
	HYPERDRIVE_SECRET: 'a secret that happens to match the pattern',
	GITHUB_APP_PRIVATE_KEY: 'key',
	OTHER_DB: binding('other'),
	hyperdrive_lower: binding('lower'),
} as unknown as Env

describe('hyperdriveOf', () => {
	it('connects through a Hyperdrive binding whose name fits the pattern', () => {
		expect(hyperdriveOf(env, 'HYPERDRIVE_SCENETEST')).toBe(
			(env as unknown as Record<string, unknown>).HYPERDRIVE_SCENETEST
		)
	})

	it.each([
		'HYPERDRIVE_SECRET',
		'GITHUB_APP_PRIVATE_KEY',
		'OTHER_DB',
		'hyperdrive_lower',
		'HYPERDRIVE_MISSING',
		'HYPERDRIVE_',
		'HYPERDRIVE__PROTO__',
		'constructor',
	])('refuses %s', (name) => {
		expect(hyperdriveOf(env, name)).toBeNull()
	})

	it('lists only the bindings a reader may name', () => {
		expect(dataBindings(env)).toEqual(['HYPERDRIVE', 'HYPERDRIVE_SCENETEST'])
	})

	it('refuses to connect through anything else', async () => {
		await expect(
			withReader(env, 'HYPERDRIVE_SECRET', 1000, () => Promise.resolve(1))
		).rejects.toThrow('no Hyperdrive binding named HYPERDRIVE_SECRET')
		expect(withSql).not.toHaveBeenCalled()
	})
})

describe('peopleOf', () => {
	const readers = [
		{ binding: 'HYPERDRIVE', project: 'sunlo' },
		{ binding: 'HYPERDRIVE_SCENETEST', project: 'scenetest' },
	]

	it("joins every database's people", async () => {
		peopleIndex.mockImplementation((sql: string) =>
			Promise.resolve({
				usernames: [`${sql}-user`, 'month'],
				uids: [`${sql}-uid`],
			})
		)
		const people = await peopleOf(env, readers)
		expect([...people.usernames]).toEqual([
			['postgresql://main-user', ['sunlo']],
			['month', ['sunlo', 'scenetest']],
			['postgresql://scenetest-user', ['scenetest']],
		])
		expect(people.uids.size).toBe(2)
	})

	it('fails when a database does not answer, so nothing reaches GitHub unchecked', async () => {
		peopleIndex.mockRejectedValueOnce(new Error('down'))
		await expect(peopleOf(env, readers.slice(0, 1))).rejects.toThrow('down')
	})

	it('takes a database without a readable user_profile as holding no people', async () => {
		peopleIndex.mockRejectedValueOnce(
			Object.assign(new Error('relation does not exist'), { code: '42P01' })
		)
		peopleIndex.mockRejectedValueOnce(
			Object.assign(new Error('permission denied'), { code: '42501' })
		)
		const people = await peopleOf(env, readers)
		expect(people.usernames.size + people.uids.size).toBe(0)
	})

	it("checks nothing when no database holds the app's people", async () => {
		const people = await peopleOf(env, [])
		expect(people.usernames.size + people.uids.size).toBe(0)
	})
})
