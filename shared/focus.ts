import { z } from 'zod'

// Every run reads every project's focus, so each field is short.
export const FOCUS_STANCE_MAX = 500
export const FOCUS_MILESTONE_MAX = 120

export const FocusStateSchema = z.enum(['active', 'parked'])
export type FocusStateType = z.infer<typeof FocusStateSchema>

// What the admin sends to `PUT /api/projects/:key/focus`. An empty
// milestone means none.
export const FocusInputSchema = z.object({
	state: FocusStateSchema,
	stance: z.string().trim().max(FOCUS_STANCE_MAX),
	milestone: z
		.string()
		.trim()
		.max(FOCUS_MILESTONE_MAX)
		.nullable()
		.transform((milestone) => milestone || null),
})
export type FocusInputType = z.input<typeof FocusInputSchema>

// The admin's focus for one project: whether it is active this sprint or
// parked, a stance in the admin's own words, and the milestone being worked
// toward, as text. `GET /api/focus` and `CrewRoom.focus()` return one for
// every project, in the projects' order.
export const FocusSchema = z.object({
	project: z.string(),
	state: FocusStateSchema,
	stance: z.string(),
	milestone: z.string().nullable(),
	// Null for a project the admin has not set a focus for.
	updatedAt: z.string().nullable(),
})
export type FocusType = z.infer<typeof FocusSchema>

// A project with no focus row reads as active, with no stance.
export const unsetFocus = (project: string): FocusType => ({
	project,
	state: 'active',
	stance: '',
	milestone: null,
	updatedAt: null,
})

// Each project's focus, in the projects' order, with the default for any
// project the admin has not set one for. A row for a project that is gone
// is left out.
export function focusOf(
	projects: ReadonlyArray<{ key: string }>,
	rows: ReadonlyArray<FocusType>
): Array<FocusType> {
	const byProject = new Map(rows.map((row) => [row.project, row]))
	return projects.map(
		(project) => byProject.get(project.key) ?? unsetFocus(project.key)
	)
}
