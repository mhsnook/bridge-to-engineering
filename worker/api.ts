import { Hono } from 'hono'
import { parse as parseCookie } from 'hono/utils/cookie'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { accessIdentity } from './access'
import { withReader } from './data'
import { activityOverview, userActivity } from './stats'
import { voiceRoutes } from './voice'

export type AppEnv = {
	Bindings: Env
	Variables: {
		admin: { uid: string; email: string; name: string }
	}
}

// Routes that answer without the admin. The Access application must let
// this prefix through too (README.md, "Sign-in").
export const PUBLIC_PREFIX = '/api/public/'

// `vite dev` has no Access in front of it. DEV_ADMIN_EMAIL belongs in
// .dev.vars only, and counts only for a request to this machine.
function devAdmin(env: Env, url: URL) {
	const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
	return local && env.DEV_ADMIN_EMAIL
		? { sub: 'dev', email: env.DEV_ADMIN_EMAIL }
		: null
}

const DaysSchema = z.coerce.number().int().min(1).max(90)
const LimitSchema = z.coerce.number().int().min(1).max(200)

// Which project's database the activity routes read, and through which
// binding: the room decides (CrewRoom.dataTarget), from the `project` the app
// sends, else the only project whose database the activity queries fit.
export type ActivityReader = (
	project: string | null
) => Promise<
	| { ok: true; at: { project: string; binding: string } }
	| { ok: false; error: string }
>

// A fresh app per call: .flue/app.ts adds the crew and agent routes to it,
// and Hono refuses new routes on an app that has served a request, which a
// cached module would have done by the time Vite reloads app.ts in dev.
export function createApi(
	activityReader: ActivityReader = () =>
		Promise.resolve({ ok: false, error: 'No project has a database reader' })
) {
	// The admin app calls these routes from its own origin, so they need no CORS.
	const app = new Hono<AppEnv>().basePath('/api')

	app.onError((err, c) => {
		if (err instanceof HTTPException) return err.getResponse()
		console.error('admin api failed', err)
		// The cause only for a verified admin: the admin check itself can throw.
		return c.json(
			{
				error: c.get('admin')
					? `The admin API failed: ${err.message}`
					: 'The admin API failed',
			},
			500
		)
	})

	// Every route needs the admin, except those under /api/public/, which must
	// each check a signature of their own (worker/images.ts). Access lets only
	// the admin reach this Worker; the token proves a request came through it.
	app.use('*', async (c, next) => {
		if (c.req.path.startsWith(PUBLIC_PREFIX)) return next()
		const dev = devAdmin(c.env, new URL(c.req.url))
		const identity =
			dev ??
			(await accessIdentity(
				c.env,
				c.req.header('cf-access-jwt-assertion') ??
					parseCookie(c.req.header('cookie') ?? '', 'CF_Authorization')
						.CF_Authorization
			))
		if (!identity) return c.json({ error: 'Sign in to use this' }, 401)
		c.set('admin', {
			uid: identity.sub,
			email: identity.email,
			name: identity.email,
		})
		await next()
	})

	app.get('/me', (c) => c.json(c.get('admin')))

	app.route('/voice', voiceRoutes)

	app.get('/activity-overview', async (c) => {
		const days = DaysSchema.safeParse(c.req.query('days') ?? 7)
		if (!days.success) {
			return c.json({ error: 'days must be a whole number from 1 to 90' }, 400)
		}
		const reader = await activityReader(c.req.query('project') ?? null)
		if (!reader.ok) return c.json({ error: reader.error }, 404)
		return c.json(
			await withReader(c.env, reader.at.binding, 30_000, (sql) =>
				activityOverview(sql, days.data)
			)
		)
	})

	app.get('/user-activity', async (c) => {
		const days = DaysSchema.safeParse(c.req.query('days') ?? 7)
		if (!days.success) {
			return c.json({ error: 'days must be a whole number from 1 to 90' }, 400)
		}
		const limit = LimitSchema.safeParse(c.req.query('limit') ?? 20)
		if (!limit.success) {
			return c.json(
				{ error: 'limit must be a whole number from 1 to 200' },
				400
			)
		}
		const reader = await activityReader(c.req.query('project') ?? null)
		if (!reader.ok) return c.json({ error: reader.error }, 404)
		return c.json(
			await withReader(c.env, reader.at.binding, 30_000, (sql) =>
				userActivity(sql, days.data, limit.data)
			)
		)
	})

	return app
}
