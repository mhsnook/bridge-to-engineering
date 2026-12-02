import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import {
	cutText,
	HANDBOOK_REQUIRED_MAX,
	HANDBOOK_REQUIRED_TOTAL,
	requiredReading,
} from '../../shared/handbook'
import {
	addHandbookDocument,
	addSuggestion,
	briefedHandbook,
	changedNote,
	decideSuggestion,
	editHandbookDocument,
	findHandbookDocument,
	handbook,
	handbookText,
	orderHandbook,
	requiredReaders,
	settleSuggestion,
	suggestionBody,
} from './handbook'
import type { Sql } from './paintings'

const AT = '2026-12-02T10:00:00.000Z'

// The same tables as CrewRoom's constructor.
function room() {
	const db = new DatabaseSync(':memory:')
	db.exec(`
		create table document (
			id integer primary key autoincrement,
			room text not null,
			name text not null collate nocase,
			revision integer not null default 0,
			unique (room, name)
		);
		create table document_revision (
			document integer not null,
			revision integer not null,
			text text not null,
			summary text not null,
			by text not null,
			by_name text not null,
			at text not null,
			primary key (document, revision)
		);
		create table handbook (
			document integer primary key,
			description text not null default '',
			position integer not null,
			retired_at text,
			updated_at text not null
		);
		create table handbook_reader (
			document integer not null,
			agent text not null,
			primary key (document, agent)
		);
		create table handbook_suggestion (
			id integer primary key autoincrement,
			document integer not null,
			agent text not null,
			passage text not null,
			why text not null,
			state text not null,
			message_id text,
			at text not null,
			decided_at text
		);
	`)
	const sql: Sql = <T>(
		strings: TemplateStringsArray,
		...values: Array<string | number | null>
	) => db.prepare(strings.join('?')).all(...values) as Array<T>
	const write = (id: number, text: string) => {
		const revision =
			(sql<{
				revision: number
			}>`select revision from document where id = ${id}`[0]?.revision ?? 0) + 1
		sql`
			insert into document_revision (document, revision, text, summary, by, by_name, at)
			values (${id}, ${revision}, ${text}, '', 'admin:u1', 'Sam', ${AT})`
		sql`update document set revision = ${revision} where id = ${id}`
	}
	const add = (name: string, description = '') => {
		const added = addHandbookDocument(sql, { name, description }, AT)
		if (!added.ok) throw new Error(added.error)
		return added.id
	}
	return { db, sql, write, add }
}

describe('cutting required reading to its caps', () => {
	it('leaves a short text whole', () => {
		expect(cutText('Name a branch after its issue.', 100)).toBe(
			'Name a branch after its issue.'
		)
	})

	it('cuts at the end of a line in the second half', () => {
		const text = `${'a'.repeat(60)}\n${'b'.repeat(60)}`
		expect(cutText(text, 100)).toBe('a'.repeat(60))
	})

	it('cuts mid-line when no line ends late enough', () => {
		expect(cutText(`ab\n${'c'.repeat(200)}`, 100)).toHaveLength(100)
	})

	it('caps each document, then all of them together', () => {
		const long = 'x'.repeat(HANDBOOK_REQUIRED_MAX + 500)
		const read = requiredReading([
			{ text: long },
			{ text: long },
			{ text: 'Short.' },
		])
		expect(read.map((doc) => doc.text.length)).toEqual([
			HANDBOOK_REQUIRED_MAX,
			HANDBOOK_REQUIRED_TOTAL - HANDBOOK_REQUIRED_MAX,
			0,
		])
		expect(read.map((doc) => doc.left)).toEqual([500, 500, 6])
	})
})

describe('the handbook', () => {
	it('starts empty, with nothing seeded', () => {
		const { sql } = room()
		expect(handbook(sql)).toEqual({
			documents: [],
			suggestions: [],
			reading: [],
		})
		expect(handbookText(briefedHandbook(sql, 'product-1'))).toBe(
			'## Handbook\n\nThe admin has not written a handbook yet.'
		)
	})

	it('adds documents in the Ready Room, at the end, unwritten', () => {
		const { sql, add } = room()
		const branches = add('How we name branches', 'How branches are named')
		const reviews = add('How we review')
		const { documents } = handbook(sql)
		expect(documents.map((doc) => [doc.id, doc.room, doc.position])).toEqual([
			[branches, 'ready', 1],
			[reviews, 'ready', 2],
		])
		expect(documents[0]).toMatchObject({
			name: 'How we name branches',
			description: 'How branches are named',
			revision: 0,
			length: 0,
			left: 0,
			readers: [],
			retiredAt: null,
		})
	})

	it("refuses a name it already has, and the Situation Report's", () => {
		const { sql, add } = room()
		add('How we name branches')
		expect(
			addHandbookDocument(
				sql,
				{ name: 'how we name BRANCHES', description: '' },
				AT
			)
		).toMatchObject({ ok: false, status: 400 })
		expect(
			addHandbookDocument(
				sql,
				{ name: 'Situation Report', description: '' },
				AT
			)
		).toMatchObject({ ok: false, status: 400 })
	})

	it("leaves an agent's room's document of the same name alone", () => {
		const { sql } = room()
		sql`insert into document (room, name) values ('product-1', 'Roadmap')`
		expect(
			addHandbookDocument(sql, { name: 'Roadmap', description: '' }, AT)
		).toMatchObject({ ok: true })
		expect(handbook(sql).documents).toHaveLength(1)
	})

	it('renames a document, unless the name is taken', () => {
		const { sql, add } = room()
		const id = add('How we name branches')
		add('How we review')
		expect(
			editHandbookDocument(sql, id, { name: 'How we review' }, AT)
		).toMatchObject({ ok: false, status: 400 })
		expect(
			editHandbookDocument(
				sql,
				id,
				{ name: 'Branches', description: 'Names' },
				AT
			)
		).toEqual({ ok: true, notes: [] })
		expect(handbook(sql).documents[0]).toMatchObject({
			name: 'Branches',
			description: 'Names',
		})
	})

	it('refuses a document that is not in the handbook', () => {
		const { sql } = room()
		sql`insert into document (room, name) values ('product-1', 'Roadmap')`
		expect(
			editHandbookDocument(sql, 1, { description: 'x' }, AT)
		).toMatchObject({
			ok: false,
			status: 404,
		})
	})

	it('reorders, keeping documents the order leaves out after the rest', () => {
		const { sql, add } = room()
		const a = add('A')
		const b = add('B')
		const c = add('C')
		orderHandbook(sql, [c, 999, a], AT)
		expect(handbook(sql).documents.map((doc) => doc.id)).toEqual([c, a, b])
	})
})

describe('required reading', () => {
	it('tells each agent added or taken off, and nobody else', () => {
		const { sql, add } = room()
		const id = add('How we name branches')
		const added = editHandbookDocument(
			sql,
			id,
			{ readers: ['product-1', 'command-2'] },
			AT
		)
		expect(added.ok && added.notes.map((note) => note.agent)).toEqual([
			'product-1',
			'command-2',
		])
		expect(added.ok && added.notes[0].what).toContain(
			'made "How we name branches" (doc:1) in the handbook required reading for you'
		)
		const changed = editHandbookDocument(
			sql,
			id,
			{ readers: ['product-1', 'command-1'] },
			AT
		)
		expect(
			changed.ok &&
				changed.notes.map((note) => [note.agent, note.what.split(' ')[0]])
		).toEqual([
			['command-1', 'made'],
			['command-2', 'took'],
		])
		expect(handbook(sql).documents[0].readers).toEqual([
			'command-1',
			'product-1',
		])
	})

	it('drops a retired document from every briefing, and says so to its readers', () => {
		const { sql, add, write } = room()
		const id = add('How we name branches', 'How branches are named')
		write(id, 'Name a branch after its issue.')
		editHandbookDocument(sql, id, { readers: ['product-1'] }, AT)
		const retired = editHandbookDocument(sql, id, { retired: true }, AT)
		expect(retired.ok && retired.notes).toEqual([
			expect.objectContaining({
				agent: 'product-1',
				what: 'retired "How we name branches" (doc:1) in the handbook, which was required reading for you',
			}),
		])
		expect(briefedHandbook(sql, 'product-1')).toEqual({
			documents: [],
			required: [],
		})
		expect(requiredReaders(sql, id)).toEqual([])
		expect(handbook(sql).documents[0].retiredAt).toBe(AT)
		const back = editHandbookDocument(sql, id, { retired: false }, AT)
		expect(back.ok && back.notes.map((note) => note.agent)).toEqual([
			'product-1',
		])
		expect(requiredReaders(sql, id)).toEqual(['product-1'])
	})

	it('briefs every agent with the list, and a reader with the text too', () => {
		const { sql, add, write } = room()
		const branches = add('How we name branches', 'How branches are named')
		const reviews = add('How we review')
		write(branches, 'Name a branch after its issue.')
		editHandbookDocument(sql, branches, { readers: ['product-1'] }, AT)

		const other = handbookText(briefedHandbook(sql, 'command-2'))
		expect(other).toContain(
			'- How we name branches (doc:1), revision 1: How branches are named'
		)
		expect(other).toContain(`- How we review (doc:${reviews}), not written yet`)
		expect(other).toContain('read it with read_document (room "ready")')
		expect(other).not.toContain('Name a branch after its issue.')

		const reader = handbookText(briefedHandbook(sql, 'product-1'))
		expect(reader).toContain(
			'### Required reading: How we name branches (doc:1), revision 1'
		)
		expect(reader).toContain('Name a branch after its issue.')
		expect(reader).not.toContain('Cut here')
	})

	it('says how much a cap left out, in the briefing and to the admin', () => {
		const { sql, add, write } = room()
		const id = add('How we name branches')
		write(id, 'y'.repeat(HANDBOOK_REQUIRED_MAX + 250))
		editHandbookDocument(sql, id, { readers: ['product-1'] }, AT)
		expect(handbookText(briefedHandbook(sql, 'product-1'))).toContain(
			'(Cut here: 250 more characters. Read the whole document with read_document.)'
		)
		const { documents, reading } = handbook(sql)
		expect(documents[0]).toMatchObject({
			length: HANDBOOK_REQUIRED_MAX + 250,
			left: 250,
		})
		expect(reading).toEqual([
			{
				agent: 'product-1',
				documents: 1,
				characters: HANDBOOK_REQUIRED_MAX,
				left: 250,
			},
		])
	})

	it('names the document the same way each time it changes', () => {
		expect(changedNote({ id: 3, name: 'How we review' })).toBe(
			changedNote({ id: 3, name: 'How we review' })
		)
	})
})

describe('what the review caught', () => {
	it('says a document the total cap pushed out did not fit, not that it is unwritten', () => {
		const { sql, add, write } = room()
		for (const name of ['A', 'B', 'C']) {
			const id = add(name)
			write(id, 'z'.repeat(HANDBOOK_REQUIRED_MAX))
			editHandbookDocument(sql, id, { readers: ['product-1'] }, AT)
		}
		const text = handbookText(briefedHandbook(sql, 'product-1'))
		expect(text).toContain('(Its text did not fit in this briefing.)')
		expect(text).not.toContain('(Not written yet.)')
	})

	it('pairs each reader note with its opposite, so a quick undo cancels out', () => {
		const { sql, add } = room()
		const id = add('How we review')
		const on = editHandbookDocument(sql, id, { readers: ['product-1'] }, AT)
		const off = editHandbookDocument(sql, id, { readers: [] }, AT)
		if (!on.ok || !off.ok) throw new Error('refused')
		expect(off.notes[0].cancels).toEqual([on.notes[0].what])
		expect(on.notes[0].cancels).toContain(off.notes[0].what)
	})

	it('settles only a kept suggestion, so a waiting card decides first', () => {
		const { sql, add } = room()
		const document = add('How we review')
		const id = addSuggestion(
			sql,
			{ document, agent: 'product-1', passage: 'p', why: 'w' },
			AT
		)
		expect(settleSuggestion(sql, id, 'applied', AT)).toBe(false)
		expect(handbook(sql).suggestions[0].state).toBe('proposed')
	})
})

describe('suggestions', () => {
	it('finds a document in force by name, id or link', () => {
		const { sql, add } = room()
		const id = add('How we name branches')
		const retired = add('Old rules')
		editHandbookDocument(sql, retired, { retired: true }, AT)
		expect(findHandbookDocument(sql, 'how we name branches')?.id).toBe(id)
		expect(findHandbookDocument(sql, id)?.id).toBe(id)
		expect(findHandbookDocument(sql, `doc:${id}`)?.id).toBe(id)
		expect(findHandbookDocument(sql, 'Old rules')).toBeNull()
		expect(findHandbookDocument(sql, 'Nothing')).toBeNull()
	})

	it('waits on its card, then is kept for the admin to apply', () => {
		const { sql, add } = room()
		const document = add('How we name branches')
		const id = addSuggestion(
			sql,
			{
				document,
				agent: 'product-1',
				passage: 'Put the issue number first.',
				why: 'Branches sort by issue.',
			},
			AT
		)
		expect(handbook(sql).suggestions[0]).toMatchObject({
			id,
			document,
			agent: 'product-1',
			state: 'proposed',
			decidedAt: null,
		})
		expect(decideSuggestion(sql, id, true, AT)).toBe(true)
		expect(decideSuggestion(sql, id, false, AT)).toBe(false)
		expect(handbook(sql).suggestions[0].state).toBe('kept')
		expect(settleSuggestion(sql, id, 'applied', AT)).toBe(true)
		expect(settleSuggestion(sql, id, 'declined', AT)).toBe(false)
		expect(handbook(sql).suggestions[0].state).toBe('applied')
	})

	it('declines a suggestion the admin does not keep', () => {
		const { sql, add } = room()
		const document = add('How we review')
		const id = addSuggestion(
			sql,
			{ document, agent: 'command-2', passage: 'p', why: 'w' },
			AT
		)
		decideSuggestion(sql, id, false, AT)
		expect(handbook(sql).suggestions[0].state).toBe('declined')
	})

	it('quotes the passage on its card and links the document', () => {
		const body = suggestionBody(
			{ id: 4, name: 'How we review' },
			'One reviewer.\nTwo for migrations.',
			'Migrations broke twice.'
		)
		expect(body).toContain('For [How we review](doc:4):')
		expect(body).toContain('> One reviewer.\n> Two for migrations.')
		expect(body).toContain('the document does not change until you do')
	})
})
