import { describe, expect, it } from 'vitest'
import { SITREP, type DocumentSummaryType } from '../../shared/crew'
import { CREW, documentLinkOptions, roomDocuments } from './documents'

const doc = (
	room: DocumentSummaryType['room'],
	name: string
): DocumentSummaryType => ({
	id: name.length,
	room,
	name,
	revision: 1,
	byName: 'Riker',
	at: '2026-10-28T07:01:00Z',
})

const sitrep = doc('command-1', SITREP)
const plan = doc('command-1', 'Business plan and status')
const roadmap = doc('product-1', 'Roadmap')
const all = [sitrep, plan, roadmap]

describe('roomDocuments', () => {
	it('gives a shared room the Situation Report alone', () => {
		expect(roomDocuments(CREW, all)).toEqual([sitrep])
	})

	it('pins the Situation Report first in the Command room', () => {
		expect(roomDocuments('command-1', all)).toEqual([sitrep, plan])
	})

	it('puts the Situation Report before another room’s own documents', () => {
		expect(roomDocuments('product-1', all)).toEqual([sitrep, roadmap])
	})

	it('leaves out a room that keeps nothing', () => {
		expect(roomDocuments('library-1', [roadmap])).toEqual([])
	})
})

describe('documentLinkOptions', () => {
	it('opens a document in the room the admin is reading', () => {
		expect(documentLinkOptions('product-1', roadmap)).toEqual({
			to: '/room/$room',
			params: { room: 'product-1' },
			search: { doc: roadmap.id },
		})
	})

	it('goes to the room that keeps a document from anywhere else', () => {
		expect(documentLinkOptions('library-1', roadmap)).toEqual({
			to: '/room/$room',
			params: { room: 'product-1' },
			search: { doc: roadmap.id },
		})
		expect(documentLinkOptions(CREW, plan)).toEqual({
			to: '/room/$room',
			params: { room: 'command-1' },
			search: { doc: plan.id },
		})
	})

	it('keeps the Situation Report where the admin already is', () => {
		expect(documentLinkOptions(CREW, sitrep)).toEqual({
			to: '/',
			search: { doc: sitrep.id },
		})
		expect(documentLinkOptions('product-1', sitrep)).toEqual({
			to: '/room/$room',
			params: { room: 'product-1' },
			search: { doc: sitrep.id },
		})
	})
})
