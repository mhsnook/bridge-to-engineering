import { validator } from 'hono/validator'
import { z } from 'zod'
import {
	HandbookDocumentInputSchema,
	HandbookEditSchema,
	HandbookOrderSchema,
	SuggestionStateInputSchema,
} from '../shared/handbook'
import type { createApi } from '../worker/api'
import { roomFor } from './crew'

const json = <S extends z.ZodType>(schema: S, error: string) =>
	validator('json', (value, c) => {
		const parsed = schema.safeParse(value)
		return parsed.success ? parsed.data : c.json({ error }, 400)
	})

const numericId = (error: string) =>
	validator('param', (value, c) => {
		const id = z.coerce.number().int().safeParse(value.id)
		return id.success ? { id: id.data } : c.json({ error }, 404)
	})

// The crew's handbook, which only the admin writes (README, "The
// handbook"). A document's text is saved through PUT /crew/documents/:id,
// like any document's.
export function handbookRoutes(api: ReturnType<typeof createApi>) {
	api.get('/crew/handbook', async (c) =>
		c.json(await (await roomFor()).handbook())
	)

	api.post(
		'/crew/handbook',
		json(HandbookDocumentInputSchema, 'Send { name, description? }'),
		async (c) => {
			const added = await (
				await roomFor()
			).addHandbookDocument(c.req.valid('json'))
			return added.ok
				? c.json({ id: added.id })
				: c.json({ error: added.error }, added.status)
		}
	)

	// Before /crew/handbook/:id, which would take "order" for an id.
	api.put(
		'/crew/handbook/order',
		json(HandbookOrderSchema, 'Send { ids }'),
		async (c) => {
			await (await roomFor()).orderHandbook(c.req.valid('json').ids)
			return c.json({ ok: true })
		}
	)

	api.put(
		'/crew/handbook/suggestions/:id',
		numericId('No such suggestion'),
		json(SuggestionStateInputSchema, 'Send { state }'),
		async (c) => {
			const ok = await (
				await roomFor()
			).settleSuggestion(c.req.valid('param').id, c.req.valid('json').state)
			return ok
				? c.json({ ok })
				: c.json({ error: 'No suggestion waiting with that id' }, 404)
		}
	)

	api.put(
		'/crew/handbook/:id',
		numericId('No such document'),
		json(
			HandbookEditSchema,
			'Send { name?, description?, retired?, readers? }'
		),
		async (c) => {
			const edited = await (
				await roomFor()
			).editHandbookDocument(c.req.valid('param').id, c.req.valid('json'))
			return edited.ok
				? c.json({ ok: true })
				: c.json({ error: edited.error }, edited.status)
		}
	)
}
