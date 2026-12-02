import { z } from 'zod'
import { crewKeys, DocumentSummarySchema } from './crew'

// The handbook is the crew's: documents in the Ready Room (`document.room`
// is READY_ROOM) that only the admin writes, kept with revisions like any
// room document. Every briefing lists them; an agent the admin names as a
// reader gets a document's text in its briefing, up to these caps.
export const HANDBOOK_NAME_MAX = 80
export const HANDBOOK_DESCRIPTION_MAX = 160
export const HANDBOOK_REQUIRED_MAX = 4000
export const HANDBOOK_REQUIRED_TOTAL = 8000
export const HANDBOOK_PASSAGE_MAX = 4000
export const HANDBOOK_WHY_MAX = 600

// One handbook document, as `GET /api/crew/handbook` lists it, without its
// text. `left` is how many characters the per-document cap leaves out of a
// reader's briefing.
export const HandbookDocumentSchema = DocumentSummarySchema.extend({
	description: z.string(),
	position: z.number(),
	retiredAt: z.string().nullable(),
	readers: z.array(z.enum(crewKeys)),
	length: z.number(),
	left: z.number(),
})
export type HandbookDocumentType = z.infer<typeof HandbookDocumentSchema>

// proposed: its card waits on the admin. kept: the admin kept it, to apply
// by hand. applied or declined: done with.
export const SuggestionStateSchema = z.enum([
	'proposed',
	'kept',
	'applied',
	'declined',
])
export type SuggestionStateType = z.infer<typeof SuggestionStateSchema>

// An agent's suggested change to a handbook document. Keeping it changes
// nothing in the document: the admin applies it in the editor.
export const HandbookSuggestionSchema = z.object({
	id: z.number(),
	document: z.number(),
	agent: z.enum(crewKeys),
	passage: z.string(),
	why: z.string(),
	state: SuggestionStateSchema,
	// The card in the agent's room that carries it.
	messageId: z.string().nullable(),
	at: z.string(),
	decidedAt: z.string().nullable(),
})
export type HandbookSuggestionType = z.infer<typeof HandbookSuggestionSchema>

// How much of an agent's required reading its briefing carries, once the
// total cap is counted.
export const ReadingSchema = z.object({
	agent: z.enum(crewKeys),
	documents: z.number(),
	characters: z.number(),
	left: z.number(),
})
export type ReadingType = z.infer<typeof ReadingSchema>

// What `GET /api/crew/handbook` returns. Documents are in the admin's
// order, retired ones too.
export const HandbookSchema = z.object({
	documents: z.array(HandbookDocumentSchema),
	suggestions: z.array(HandbookSuggestionSchema),
	reading: z.array(ReadingSchema),
})
export type HandbookType = z.infer<typeof HandbookSchema>

const Name = z.string().trim().min(1).max(HANDBOOK_NAME_MAX)
const Description = z.string().trim().max(HANDBOOK_DESCRIPTION_MAX)

// `POST /api/crew/handbook`: a new, empty document at the end of the
// handbook. Its text is saved like any document's, from revision 0.
export const HandbookDocumentInputSchema = z.object({
	name: Name,
	description: Description.default(''),
})
export type HandbookDocumentInputType = z.input<
	typeof HandbookDocumentInputSchema
>

// `PUT /api/crew/handbook/:id`. `readers` replaces the list of agents that
// must read the document.
export const HandbookEditSchema = z.object({
	name: Name.optional(),
	description: Description.optional(),
	retired: z.boolean().optional(),
	readers: z.array(z.enum(crewKeys)).max(crewKeys.length).optional(),
})
export type HandbookEditType = z.infer<typeof HandbookEditSchema>

// `PUT /api/crew/handbook/order`: every handbook document's id, in order.
export const HandbookOrderSchema = z.object({
	ids: z.array(z.number().int()).max(200),
})
export type HandbookOrderType = z.infer<typeof HandbookOrderSchema>

// `PUT /api/crew/handbook/suggestions/:id`: the admin is done with a kept
// suggestion.
export const SuggestionStateInputSchema = z.object({
	state: z.enum(['applied', 'declined']),
})
export type SuggestionStateInputType = z.infer<
	typeof SuggestionStateInputSchema
>

// A text cut to at most `max` characters, at the end of a line where one
// falls in the second half.
export function cutText(text: string, max: number) {
	if (text.length <= max) return text
	const cut = text.slice(0, Math.max(0, max))
	const lineEnd = cut.lastIndexOf('\n')
	return (lineEnd > max / 2 ? cut.slice(0, lineEnd) : cut).trimEnd()
}

// An agent's required reading as its briefing carries it, in the
// handbook's order: each document up to HANDBOOK_REQUIRED_MAX, and all of
// them up to HANDBOOK_REQUIRED_TOTAL. `left` is what was cut from each.
export function requiredReading<T extends { text: string }>(
	documents: ReadonlyArray<T>
): Array<T & { left: number }> {
	let budget = HANDBOOK_REQUIRED_TOTAL
	return documents.map((document) => {
		const shown = cutText(
			document.text,
			Math.min(HANDBOOK_REQUIRED_MAX, budget)
		)
		budget -= shown.length
		return {
			...document,
			text: shown,
			left: document.text.length - shown.length,
		}
	})
}
