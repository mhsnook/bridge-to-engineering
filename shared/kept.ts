import { z } from 'zod'
import {
	CharterEntrySchema,
	crewKeys,
	displayName,
	isCrewKey,
	MemorySchema,
	OpenItemSchema,
	projectOfPlace,
	TodoSchema,
} from './crew'

// What the settings page lists and moves: everything an agent or a room
// keeps that the admin can edit row by row. Documents and characters are
// read through their own routes.

// The crew's charter is Common Knowledge, in a table of its own; this is
// its owner wherever charters are listed together.
export const CREW_CHARTER = 'crew'

// What a charter entry holds, the same as the routes that add and edit one.
export const CHARTER_TEXT_MAX = 300

const ProjectPlaceSchema = z.templateLiteral([
	'project:',
	z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
])

// Whose charter: an agent's room, a project's rules, or the crew's.
export const CharterOwnerSchema = z.union([
	z.enum(crewKeys),
	ProjectPlaceSchema,
	z.literal(CREW_CHARTER),
])
export type CharterOwnerType = z.infer<typeof CharterOwnerSchema>

const agent = z.enum(crewKeys)

// What GET /api/crew/kept answers: every row the settings page lists.
export const KeptSchema = z.object({
	memory: z.array(MemorySchema.extend({ agent })),
	// Every to-do, done or not, however old.
	todos: z.array(TodoSchema.extend({ agent })),
	// The open ones; a closed item is history.
	openItems: z.array(OpenItemSchema.extend({ agent })),
	// Kept entries. A proposed one is a card in its room until the admin
	// answers it.
	charter: z.array(
		z.object({
			id: z.number(),
			// A string, not CharterOwnerSchema: an old row's room is never
			// rewritten, and one stray value must not fail the whole page.
			owner: z.string(),
			kind: CharterEntrySchema.shape.kind,
			text: z.string(),
			at: z.string(),
			keptAt: z.string().nullable(),
		})
	),
	knowledge: z.array(
		z.object({ id: z.number(), text: z.string(), at: z.string() })
	),
})
export type KeptType = z.infer<typeof KeptSchema>

// One row, by its table and id. `knowledge` is a row of the crew's charter
// (common_knowledge), whose ids can repeat a `charter` row's.
export const KeptRefSchema = z.object({
	type: z.enum(['memory', 'todo', 'open-item', 'charter', 'knowledge']),
	id: z.number().int(),
})
export type KeptRefType = z.infer<typeof KeptRefSchema>
export type KeptKind = KeptRefType['type']

// A batch is one transaction in the room, which handles thousands of rows;
// the cap only stops a runaway request.
export const KEPT_BATCH_MAX = 5000
const items = z.array(KeptRefSchema).min(1).max(KEPT_BATCH_MAX)

// POST /api/crew/kept/delete. Each row goes the way the details panels
// remove one: a memory, to-do or crew entry is deleted, an open item
// closed, a charter entry dropped.
export const KeptDeleteSchema = z.object({ items })

// `to` is an agent for memories, to-dos and open items, and a charter's
// owner for charter entries. `kind` is what an entry becomes in an agent's
// charter when it was not a principle or a lesson already.
export const KeptMoveSchema = z.object({
	items,
	to: CharterOwnerSchema,
	kind: z.enum(['principle', 'lesson']).optional(),
})
export type KeptMoveType = z.infer<typeof KeptMoveSchema>

export const isWorkspaceKind = (type: KeptKind) =>
	type === 'memory' || type === 'todo' || type === 'open-item'

// A charter's name where charters are listed together.
export function charterOwnerName(
	owner: string,
	projectName: (key: string) => string | undefined = () => undefined
) {
	if (owner === CREW_CHARTER) return "The crew's charter"
	if (isCrewKey(owner)) return `${displayName(owner)}'s charter`
	const project = projectOfPlace(owner)
	return project
		? `${projectName(project) ?? project}'s rules`
		: `The ${owner} charter`
}
