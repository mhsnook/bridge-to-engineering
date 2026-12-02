import { z } from 'zod'

// A project's database reader: how the Worker reaches the project's
// database, read-only, for run_sql, describe_database, activity_between, the
// Activity page and the charts. Only the admin sets it; the connection it
// names is a binding the admin adds to wrangler.jsonc, so connecting a
// project's data is a deliberate step taken once per app.

// A binding a reader may name: HYPERDRIVE, or HYPERDRIVE_ followed by
// capitals, digits and underscores, such as HYPERDRIVE_SCENETEST. The Worker
// also checks that the name is a Hyperdrive binding it has (worker/data.ts).
export const DATA_BINDING_PATTERN = /^HYPERDRIVE(?:_[A-Z0-9]+)*$/
export const DATA_BINDING_MAX = 60

export const DataBindingSchema = z
	.string()
	.max(DATA_BINDING_MAX)
	.regex(
		DATA_BINDING_PATTERN,
		'A binding is HYPERDRIVE, or HYPERDRIVE_ and capitals, digits and underscores'
	)

// What the crew should know about a database that its catalog cannot say,
// such as what a null column means. describe_database returns it first.
export const DATA_NOTES_MAX = 4000

// How the Worker reaches the database. A Hyperdrive binding is the one kind
// today; a Supabase database needs it, since a Worker's own TLS socket
// cannot verify Supabase's CA.
export const DataConnectionSchema = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('hyperdrive'), binding: DataBindingSchema }),
])
export type DataConnectionType = z.infer<typeof DataConnectionSchema>

// What the admin sends to `PUT /api/projects/:key/data`.
export const ProjectDataInputSchema = z.object({
	connection: DataConnectionSchema,
	// Whether the hand-written activity queries fit this database's schema:
	// the Activity page, the charts in the project's room, activity_between,
	// and the check that keeps the app's usernames off GitHub.
	activityQueries: z.boolean(),
	notes: z.string().trim().max(DATA_NOTES_MAX),
})
export type ProjectDataInputType = z.input<typeof ProjectDataInputSchema>

// One project's reader, as `GET /api/data` and `CrewRoom.projectData()`
// return it.
export const ProjectDataSchema = z.object({
	project: z.string(),
	connection: DataConnectionSchema,
	activityQueries: z.boolean(),
	notes: z.string(),
	// False when this Worker has no binding by the name the connection gives,
	// for example after the binding left wrangler.jsonc. Nothing connects then.
	connected: z.boolean(),
	updatedAt: z.string(),
})
export type ProjectDataType = z.infer<typeof ProjectDataSchema>

// `GET /api/data`: every project's reader, in the projects' order, and the
// bindings this Worker has that a reader may name.
export const DataReadersSchema = z.object({
	readers: z.array(ProjectDataSchema),
	bindings: z.array(z.string()),
})
export type DataReadersType = z.infer<typeof DataReadersSchema>

// A reader the room can connect through, with what it can run.
export const readable = (reader: ProjectDataType | undefined) =>
	!!reader?.connected

export const hasActivity = (reader: ProjectDataType | undefined) =>
	!!reader?.connected && reader.activityQueries
