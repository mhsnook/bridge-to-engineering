import { validator } from 'hono/validator'
import { CheckinSettingsInputSchema } from '../shared/checkin'
import type { createApi } from '../worker/api'
import { roomFor } from './crew'

// The admin's check-in settings: the sprint calendar and the cap on open
// milestones and epics (README, "The morning check-in"). A check-in starts
// from `POST /api/crew/rooms/command-1/threads` with
// `{ start: { from: 'checkin' } }`.
export function checkinRoutes(api: ReturnType<typeof createApi>) {
	api.get('/crew/checkin', async (c) =>
		c.json(await (await roomFor()).checkinSettings())
	)

	api.put(
		'/crew/checkin',
		validator('json', (value, c) => {
			const parsed = CheckinSettingsInputSchema.safeParse(value)
			return parsed.success
				? parsed.data
				: c.json(
						{
							error:
								'Send { calendar: { anchor, blocks } | null, cap: number | null }',
						},
						400
					)
		}),
		async (c) =>
			c.json(await (await roomFor()).setCheckinSettings(c.req.valid('json')))
	)
}
