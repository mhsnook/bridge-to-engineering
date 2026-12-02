import {
	crewKeys,
	displayName,
	documentHref,
	isCrewKey,
	READY_ROOM,
	SITREP,
	type CrewKey,
} from '../../shared/crew'
import {
	cutText,
	HANDBOOK_REQUIRED_MAX,
	requiredReading,
	SuggestionStateSchema,
	type HandbookDocumentType,
	type HandbookEditType,
	type HandbookSuggestionType,
	type HandbookType,
	type ReadingType,
} from '../../shared/handbook'
import type { Sql } from './paintings'

// The tables, in the room's `create table if not exists` block:
// - handbook: one row per handbook document, keyed by its `document` id
// - handbook_reader: the agents that must read a document
// - handbook_suggestion: the agents' suggested changes, each on a card

type HandbookRow = {
	id: number
	name: string
	revision: number
	by_name: string | null
	at: string | null
	text: string | null
	description: string | null
	position: number | null
	retired_at: string | null
}

type SuggestionRow = {
	id: number
	document: number
	agent: string
	passage: string
	why: string
	state: string
	message_id: string | null
	at: string
	decided_at: string | null
}

// A handbook document with its current text, for the briefing and the
// export.
type WrittenDocument = Omit<HandbookDocumentType, 'length' | 'left'> & {
	text: string
}

function writtenDocuments(sql: Sql): Array<WrittenDocument> {
	const readers = sql<{ document: number; agent: string }>`
		select document, agent from handbook_reader`
	return sql<HandbookRow>`
		select d.id, d.name, d.revision, r.by_name, r.at, r.text,
			h.description, h.position, h.retired_at
		from document d
		left join handbook h on h.document = d.id
		left join document_revision r on r.document = d.id and r.revision = d.revision
		where d.room = ${READY_ROOM}
		order by coalesce(h.position, d.id), d.id`.map((row) => ({
		id: row.id,
		room: READY_ROOM,
		name: row.name,
		revision: row.revision,
		byName: row.by_name,
		at: row.at,
		text: row.text ?? '',
		description: row.description ?? '',
		position: row.position ?? row.id,
		retiredAt: row.retired_at,
		readers: crewKeys.filter((agent) =>
			readers.some((one) => one.document === row.id && one.agent === agent)
		),
	}))
}

const toSuggestion = (row: SuggestionRow): HandbookSuggestionType | null =>
	isCrewKey(row.agent)
		? {
				id: row.id,
				document: row.document,
				agent: row.agent,
				passage: row.passage,
				why: row.why,
				state: SuggestionStateSchema.catch('proposed').parse(row.state),
				messageId: row.message_id,
				at: row.at,
				decidedAt: row.decided_at,
			}
		: null

const inForce = (documents: Array<WrittenDocument>) =>
	documents.filter((doc) => !doc.retiredAt)

function readingOf(documents: Array<WrittenDocument>, agent: CrewKey) {
	return requiredReading(
		inForce(documents).filter((doc) => doc.readers.includes(agent))
	)
}

export function handbook(sql: Sql): HandbookType {
	const documents = writtenDocuments(sql)
	const reading = crewKeys.flatMap((agent): Array<ReadingType> => {
		const read = readingOf(documents, agent)
		return read.length
			? [
					{
						agent,
						documents: read.length,
						characters: read.reduce((sum, doc) => sum + doc.text.length, 0),
						left: read.reduce((sum, doc) => sum + doc.left, 0),
					},
				]
			: []
	})
	return {
		documents: documents.map(({ text, ...doc }) =>
			Object.assign(doc, {
				length: text.length,
				left: text.length - cutText(text, HANDBOOK_REQUIRED_MAX).length,
			})
		),
		suggestions: sql<SuggestionRow>`
			select * from handbook_suggestion order by id desc`.flatMap(
			(row) => toSuggestion(row) ?? []
		),
		reading,
	}
}

// A handbook document by its id or name, for an agent's tool.
export function findHandbookDocument(sql: Sql, ref: string | number) {
	const documents = inForce(writtenDocuments(sql))
	const name = String(ref).trim().toLowerCase()
	return (
		documents.find((doc) =>
			typeof ref === 'number'
				? doc.id === ref
				: doc.name.toLowerCase() === name || documentHref(doc.id) === name
		) ?? null
	)
}

const takenName = (sql: Sql, name: string, except: number | null) =>
	sql<{ id: number }>`
		select id from document
		where room = ${READY_ROOM} and name = ${name} and id != ${except ?? -1}`
		.length > 0

function nameProblem(sql: Sql, name: string, except: number | null) {
	if (name.toLowerCase() === SITREP.toLowerCase()) {
		return `"${SITREP}" is ${displayName('command-1')}'s document, not one for the handbook.`
	}
	if (takenName(sql, name, except)) {
		return `The handbook already has a document named "${name}".`
	}
	return null
}

type Refused = { ok: false; status: 400 | 404; error: string }

// A new, empty document at the end of the handbook.
export function addHandbookDocument(
	sql: Sql,
	input: { name: string; description: string },
	at: string
): { ok: true; id: number } | Refused {
	const problem = nameProblem(sql, input.name, null)
	if (problem) return { ok: false, status: 400, error: problem }
	const { id } = sql<{ id: number }>`
		insert into document (room, name) values (${READY_ROOM}, ${input.name})
		returning id`[0]
	const position =
		sql<{ last: number | null }>`select max(position) as last from handbook`[0]
			?.last ?? 0
	sql`
		insert into handbook (document, description, position, updated_at)
		values (${id}, ${input.description}, ${position + 1}, ${at})`
	return { ok: true, id }
}

// `cancels` holds the opposite notes: while the agent has not read one of
// them, the two cancel out and it hears neither.
export type HandbookNote = {
	agent: CrewKey
	what: string
	cancels?: Array<string>
}

const named = (doc: { id: number; name: string }) =>
	`"${doc.name}" (${documentHref(doc.id)}) in the handbook`

// The admin's change to a document's name, description, retirement or
// readers. Each agent whose required reading changed hears about it.
export function editHandbookDocument(
	sql: Sql,
	id: number,
	edit: HandbookEditType,
	at: string
): { ok: true; notes: Array<HandbookNote> } | Refused {
	const before = writtenDocuments(sql).find((doc) => doc.id === id)
	if (!before) return { ok: false, status: 404, error: 'No such document' }
	if (edit.name !== undefined && edit.name !== before.name) {
		const problem = nameProblem(sql, edit.name, id)
		if (problem) return { ok: false, status: 400, error: problem }
		sql`update document set name = ${edit.name} where id = ${id}`
	}
	const retiredAt =
		edit.retired === undefined
			? before.retiredAt
			: edit.retired
				? (before.retiredAt ?? at)
				: null
	sql`
		insert into handbook (document, description, position, retired_at, updated_at)
		values (${id}, ${edit.description ?? before.description}, ${before.position}, ${retiredAt}, ${at})
		on conflict (document) do update set
			description = excluded.description,
			retired_at = excluded.retired_at,
			updated_at = excluded.updated_at`
	if (edit.readers) {
		sql`delete from handbook_reader where document = ${id}`
		for (const agent of new Set(edit.readers)) {
			sql`insert into handbook_reader (document, agent) values (${id}, ${agent})`
		}
	}
	const after = { ...before, name: edit.name ?? before.name }
	const readers = edit.readers ?? before.readers
	const wasRead = before.retiredAt ? [] : before.readers
	const isRead = retiredAt ? [] : readers
	const made = `made ${named(after)} required reading for you: follow it closely. Your briefing carries its text under "Handbook"`
	const retired = `retired ${named(after)}, which was required reading for you`
	const tookOff = `took ${named(after)} off your required reading`
	const notes: Array<HandbookNote> = [
		...isRead
			.filter((agent) => !wasRead.includes(agent))
			.map((agent) => ({ agent, what: made, cancels: [retired, tookOff] })),
		...wasRead
			.filter((agent) => !isRead.includes(agent))
			.map((agent) => ({
				agent,
				what: retiredAt ? retired : tookOff,
				cancels: [made],
			})),
	]
	return { ok: true, notes }
}

// The admin's order for the handbook. Ids it leaves out keep their place
// after the ones it names.
export function orderHandbook(
	sql: Sql,
	ids: ReadonlyArray<number>,
	at: string
) {
	const documents = writtenDocuments(sql)
	const known = ids.filter((id) => documents.some((doc) => doc.id === id))
	const order = [
		...new Set(known),
		...documents.map((doc) => doc.id).filter((id) => !known.includes(id)),
	]
	order.forEach((id, index) => {
		const description =
			documents.find((doc) => doc.id === id)?.description ?? ''
		sql`
			insert into handbook (document, description, position, updated_at)
			values (${id}, ${description}, ${index + 1}, ${at})
			on conflict (document) do update set
				position = excluded.position, updated_at = excluded.updated_at`
	})
}

// What an agent whose required reading the admin rewrote hears: one line a
// document until its next run, however many times it was saved.
export const changedNote = (doc: { id: number; name: string }) =>
	`changed ${named(doc)}, which is required reading for you: its current text is under "Handbook" in this briefing`

export function requiredReaders(sql: Sql, id: number): Array<CrewKey> {
	const doc = writtenDocuments(sql).find((one) => one.id === id)
	return doc && !doc.retiredAt ? doc.readers : []
}

export function addSuggestion(
	sql: Sql,
	input: { document: number; agent: CrewKey; passage: string; why: string },
	at: string
) {
	return sql<{ id: number }>`
		insert into handbook_suggestion (document, agent, passage, why, state, at)
		values (${input.document}, ${input.agent}, ${input.passage}, ${input.why}, 'proposed', ${at})
		returning id`[0].id
}

export const linkSuggestion = (sql: Sql, id: number, messageId: string) =>
	sql`update handbook_suggestion set message_id = ${messageId} where id = ${id}`

export const suggestionBody = (
	doc: { id: number; name: string },
	passage: string,
	why: string
) =>
	`For [${doc.name}](${documentHref(doc.id)}):\n\n${passage
		.split('\n')
		.map((line) => `> ${line}`)
		.join(
			'\n'
		)}\n\n${why}\n\nKeeping it records it against the document for you to apply; the document does not change until you do.`

// The admin's answer on a suggestion's card. Only a waiting one changes.
export function decideSuggestion(
	sql: Sql,
	id: number,
	keep: boolean,
	at: string
) {
	return (
		sql`
			update handbook_suggestion set state = ${keep ? 'kept' : 'declined'}, decided_at = ${at}
			where id = ${id} and state = 'proposed'
			returning id`.length > 0
	)
}

// The admin is done with a kept suggestion.
export function settleSuggestion(
	sql: Sql,
	id: number,
	state: 'applied' | 'declined',
	at: string
) {
	return (
		sql`
			update handbook_suggestion set state = ${state}, decided_at = ${at}
			where id = ${id} and state = 'kept'
			returning id`.length > 0
	)
}

// The handbook as an agent's briefing carries it.
export type BriefedHandbookType = {
	documents: Array<
		Pick<HandbookDocumentType, 'id' | 'name' | 'revision' | 'description'>
	>
	required: Array<{
		id: number
		name: string
		revision: number
		text: string
		left: number
	}>
}

export function briefedHandbook(sql: Sql, agent: CrewKey): BriefedHandbookType {
	const documents = inForce(writtenDocuments(sql))
	return {
		documents: documents.map(({ id, name, revision, description }) => ({
			id,
			name,
			revision,
			description,
		})),
		required: readingOf(documents, agent).map(
			({ id, name, revision, text, left }) => ({
				id,
				name,
				revision,
				text,
				left,
			})
		),
	}
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

// The briefing's "Handbook" section: every document in force by name, and
// the text of the ones this agent must read.
export function handbookText(handbook: BriefedHandbookType) {
	const intro =
		'The admin keeps a handbook for the whole crew: how they want work done. Before work one of these documents governs, read it with read_document (room "ready"), and link it when you cite it. Only the admin writes them; suggest a change with suggest_handbook_change.'
	const lines = handbook.documents.map((doc) => {
		const written = doc.revision
			? `revision ${doc.revision}`
			: 'not written yet'
		const about = doc.description ? `: ${oneLine(doc.description)}` : ''
		return `- ${doc.name} (${documentHref(doc.id)}), ${written}${about}`
	})
	const required = handbook.required.map((doc) => {
		const heading = `### Required reading: ${doc.name} (${documentHref(doc.id)}), revision ${doc.revision}`
		const cut = doc.left
			? `(Cut here: ${doc.left} more characters. Read the whole document with read_document.)`
			: ''
		const text =
			doc.text ||
			(doc.left
				? '(Its text did not fit in this briefing.)'
				: '(Not written yet.)')
		return [
			heading,
			'The admin asks you to follow this one closely.',
			text,
			cut,
		]
			.filter(Boolean)
			.join('\n\n')
	})
	return [
		'## Handbook',
		lines.length ? intro : 'The admin has not written a handbook yet.',
		lines.join('\n'),
		...required,
	]
		.filter(Boolean)
		.join('\n\n')
}

// The handbook for the keepsakes export: each document's place, description,
// readers and whether it is retired. Its text is under `documents`.
export function handbookKeepsakes(sql: Sql) {
	const suggestions = handbook(sql).suggestions
	return writtenDocuments(sql).map((doc) =>
		Object.assign(
			{ name: doc.name, position: doc.position },
			doc.description ? { description: doc.description } : {},
			doc.retiredAt ? { retired_at: doc.retiredAt } : {},
			{
				required_for: doc.readers,
				suggestions: suggestions
					.filter((one) => one.document === doc.id)
					.map((one) => ({
						agent: one.agent,
						state: one.state,
						passage: one.passage,
						why: one.why,
						at: one.at,
					})),
			}
		)
	)
}
