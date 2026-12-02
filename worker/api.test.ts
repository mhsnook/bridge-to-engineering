import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ActivityOverviewSchema, UserActivitySchema } from '../src/lib/stats'

const accessIdentity = vi.fn()
vi.mock('./access', () => ({ accessIdentity }))

const OVERVIEW = {
	since: '2026-10-16T00:00:00+00:00',
	days: [
		{
			day: '2026-10-16',
			active_users: 1,
			new_users: 0,
			reviewers: 1,
			reviews: 3,
			cards_added: 0,
			decks_created: 0,
			phrases_added: 0,
			translations_added: 0,
			requests_added: 0,
			comments_added: 0,
			playlists_added: 0,
			chat_messages: 0,
		},
	],
	totals: {
		total_users: 11,
		onboarded_users: 9,
		active_users: 1,
		active_users_prev: 2,
		new_users: 0,
		new_users_prev: 1,
		reviews: 3,
		reviews_prev: 5,
	},
}

const USER_ACTIVITY = {
	most_active: [
		{
			uid: 'u1',
			username: 'ana',
			email: 'ana@example.test',
			actions: 3,
			reviews: 3,
			contributions: 0,
			active_days: 1,
			last_active_at: '2026-10-16T10:00:00+00:00',
			deck_langs: ['hin'],
		},
	],
	newest: [
		{
			uid: 'u2',
			username: null,
			email: 'new@example.test',
			created_at: '2026-10-16T09:00:00+00:00',
			last_sign_in_at: null,
			onboarded: false,
			deck_langs: null,
			reviews: 0,
		},
	],
}

const end = vi.fn().mockResolvedValue(undefined)
const queries: Array<{ text: string; values: Array<unknown> }> = []
const sql = Object.assign(
	(strings: TemplateStringsArray, ...values: Array<unknown>) => {
		const text = strings.join('$')
		queries.push({ text, values })
		if (text.includes("'most_active'")) {
			return Promise.resolve([{ result: USER_ACTIVITY }])
		}
		return Promise.resolve([{ result: OVERVIEW }])
	},
	{ end }
)
const postgres = vi.fn(() => sql)
vi.mock('postgres', () => ({ default: postgres }))

const { createApi } = await import('./api')
const readers: Array<string | null> = []
const app = createApi((project) => {
	readers.push(project)
	return Promise.resolve(
		project === 'elsewhere'
			? { ok: false, error: 'No project has the key "elsewhere".' }
			: { ok: true, at: { project: 'app', binding: 'HYPERDRIVE_APP' } }
	)
})

const HYPERDRIVE_URL = 'postgresql://admin_reader:pw@hyperdrive.local/postgres'

function makeEnv() {
	return {
		HYPERDRIVE_APP: { connectionString: HYPERDRIVE_URL },
	} as unknown as Env
}

function get(
	path: string,
	env = makeEnv(),
	token: string | null = 'user-token',
	method = 'GET'
) {
	return app.request(
		path,
		{ method, headers: token ? { 'cf-access-jwt-assertion': token } : {} },
		env
	)
}

beforeEach(() => {
	queries.length = 0
	readers.length = 0
	end.mockClear()
	postgres.mockClear()
	accessIdentity.mockReset()
	accessIdentity.mockImplementation((_env: Env, token?: string) =>
		Promise.resolve(token ? { sub: 'user-1', email: 'em@example.test' } : null)
	)
})

describe('auth', () => {
	it('rejects a request that did not come through Access', async () => {
		const res = await get('/api/activity-overview', makeEnv(), null)
		expect(res.status).toBe(401)
		expect(postgres).not.toHaveBeenCalled()
	})

	it('rejects a token Access did not sign', async () => {
		accessIdentity.mockResolvedValue(null)
		expect((await get('/api/activity-overview')).status).toBe(401)
	})

	it('reads the token from the cookie when the header is missing', async () => {
		const res = await app.request(
			'/api/me',
			{ headers: { cookie: 'CF_Authorization=cookie-token' } },
			makeEnv()
		)
		expect(res.status).toBe(200)
		expect(accessIdentity).toHaveBeenCalledWith(
			expect.anything(),
			'cookie-token'
		)
	})

	it('says who the admin is', async () => {
		expect(await (await get('/api/me')).json()).toEqual({
			uid: 'user-1',
			email: 'em@example.test',
			name: 'em@example.test',
		})
	})

	it('takes DEV_ADMIN_EMAIL on localhost only', async () => {
		const env = { ...makeEnv(), DEV_ADMIN_EMAIL: 'dev@example.test' } as Env
		const local = await app.request('http://localhost:5174/api/me', {}, env)
		expect(await local.json()).toMatchObject({ email: 'dev@example.test' })
		const remote = await app.request('https://bridge.test/api/me', {}, env)
		expect(remote.status).toBe(401)
	})
})

describe('GET /api/activity-overview', () => {
	it.each(['0', '91', 'abc', '7.5'])('rejects days=%s', async (days) => {
		const res = await get(`/api/activity-overview?days=${days}`)
		expect(res.status).toBe(400)
		expect(queries).toHaveLength(0)
	})

	it('returns the overview shape the app parses', async () => {
		const res = await get('/api/activity-overview?days=14')
		expect(res.status).toBe(200)
		const body = await res.json()
		expect(ActivityOverviewSchema.parse(body)).toEqual(OVERVIEW)
		expect(queries.at(-1)?.values).toContain(14)
		expect(postgres).toHaveBeenCalledWith(
			HYPERDRIVE_URL,
			expect.objectContaining({ max: 1, fetch_types: false })
		)
		expect(end).toHaveBeenCalledTimes(postgres.mock.calls.length)
	})

	it('reads the project the app names, through its binding', async () => {
		const res = await get('/api/activity-overview?project=app&days=7')
		expect(res.status).toBe(200)
		expect(readers).toEqual(['app'])
		expect(postgres).toHaveBeenCalledWith(HYPERDRIVE_URL, expect.anything())
	})

	it('answers 404 with the reason when no reader fits', async () => {
		const res = await get('/api/activity-overview?project=elsewhere')
		expect(res.status).toBe(404)
		expect(await res.json()).toEqual({
			error: 'No project has the key "elsewhere".',
		})
		expect(postgres).not.toHaveBeenCalled()
	})

	it('connects through nothing but a Hyperdrive binding in env', async () => {
		const res = await get('/api/activity-overview', {
			HYPERDRIVE_APP: 'a secret, not a binding',
		} as unknown as Env)
		expect(res.status).toBe(500)
		expect(postgres).not.toHaveBeenCalled()
	})
})

describe('GET /api/user-activity', () => {
	it('rejects a bad limit', async () => {
		expect((await get('/api/user-activity?days=7&limit=0')).status).toBe(400)
		expect((await get('/api/user-activity?days=7&limit=201')).status).toBe(400)
	})

	it('returns the user activity shape the app parses, with a default limit', async () => {
		const res = await get('/api/user-activity?days=30')
		expect(res.status).toBe(200)
		expect(UserActivitySchema.parse(await res.json())).toEqual(USER_ACTIVITY)
		expect(queries.at(-1)?.values).toEqual(expect.arrayContaining([30, 20]))
	})
})

describe('/api/public', () => {
	const open = createApi()
	open.get('/public/ping', (c) => c.text('pong'))
	open.get('/crew/ping', (c) => c.text('pong'))

	it('answers a public route without a token', async () => {
		const res = await open.request('/api/public/ping', {}, makeEnv())
		expect(res.status).toBe(200)
		expect(accessIdentity).not.toHaveBeenCalled()
	})

	it('still needs the admin everywhere else', async () => {
		expect((await open.request('/api/crew/ping', {}, makeEnv())).status).toBe(
			401
		)
		expect((await open.request('/api/publicity', {}, makeEnv())).status).toBe(
			401
		)
	})
})

describe('/api/voice', () => {
	const run = vi.fn()
	const voiceEnv = () => ({ ...makeEnv(), AI: { run } }) as unknown as Env
	const post = (path: string, body: BodyInit, contentType: string) =>
		app.request(
			path,
			{
				method: 'POST',
				body,
				headers: {
					'cf-access-jwt-assertion': 'user-token',
					'content-type': contentType,
				},
			},
			voiceEnv()
		)

	beforeEach(() => run.mockReset())

	it('needs an admin, like every route', async () => {
		const res = await app.request(
			'/api/voice/transcribe',
			{ method: 'POST', body: 'x' },
			voiceEnv()
		)
		expect(res.status).toBe(401)
		expect(run).not.toHaveBeenCalled()
	})

	it('transcribes a recording with nova-3, without the codecs parameter', async () => {
		run.mockResolvedValue({
			results: {
				channels: [{ alternatives: [{ transcript: 'Hey, sitrep?' }] }],
			},
		})
		const res = await post(
			'/api/voice/transcribe',
			new Uint8Array([1, 2, 3]),
			'audio/webm;codecs=opus'
		)
		expect(res.status).toBe(200)
		expect(await res.json()).toEqual({ text: 'Hey, sitrep?' })
		expect(run.mock.calls[0][0]).toBe('@cf/deepgram/nova-3')
		expect(run.mock.calls[0][1]).toMatchObject({
			audio: { contentType: 'audio/webm' },
			smart_format: true,
		})
	})

	it('refuses a body that is not audio', async () => {
		const res = await post('/api/voice/transcribe', '{}', 'application/json')
		expect(res.status).toBe(400)
		expect(run).not.toHaveBeenCalled()
	})

	it('speaks in the agent’s own voice, as MP3', async () => {
		run.mockResolvedValue(new Response(new Uint8Array([9, 9])))
		const res = await post(
			'/api/voice/speak',
			JSON.stringify({ text: 'Aye, captain.', agent: 'command-1' }),
			'application/json'
		)
		expect(res.status).toBe(200)
		expect(res.headers.get('content-type')).toBe('audio/mpeg')
		expect(run.mock.calls[0][0]).toBe('@cf/deepgram/aura-2-en')
		expect(run.mock.calls[0][1]).toMatchObject({
			text: 'Aye, captain.',
			speaker: 'orion',
			encoding: 'mp3',
		})
	})

	it('refuses a speaker who is not on the crew', async () => {
		const res = await post(
			'/api/voice/speak',
			JSON.stringify({ text: 'Hello', agent: 'worf' }),
			'application/json'
		)
		expect(res.status).toBe(400)
		expect(run).not.toHaveBeenCalled()
	})
})
