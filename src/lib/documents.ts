import {
	READY_ROOM,
	SITREP,
	type DocumentRoomType,
	type DocumentSummaryType,
	type RoomKey,
} from '../../shared/crew'
import { dayLabel } from './format'

// Any shared room, which is not a room in `roomKeys`.
export const CREW = 'crew'
export type DetailsRoom = RoomKey | typeof CREW

// The details of the room a document belongs to. The handbook's documents
// belong to the Ready Room, whose details are a shared room's.
export const detailsOf = (room: DocumentRoomType): DetailsRoom =>
	room === READY_ROOM ? CREW : room

// A room's details panel opens the Situation Report, which every agent
// reads, and the room's own documents. A shared room's opens the
// handbook's documents too.
export const showsDocument = (
	room: DetailsRoom,
	document: DocumentSummaryType
) => document.name === SITREP || detailsOf(document.room) === room

// What one room's details panel lists under Documents, with the Situation
// Report first. The handbook has a section of its own.
export const roomDocuments = (
	room: DetailsRoom,
	documents: Array<DocumentSummaryType>
): Array<DocumentSummaryType> =>
	documents
		.filter((doc) => doc.room !== READY_ROOM && showsDocument(room, doc))
		.toSorted((a, b) => Number(b.name === SITREP) - Number(a.name === SITREP))

// Where a link to a document goes: the room the admin is reading, when its
// details open that document, and otherwise the room that keeps it.
export function documentLinkOptions(
	from: DetailsRoom,
	document: DocumentSummaryType
) {
	const room = showsDocument(from, document) ? from : detailsOf(document.room)
	const search = { doc: document.id }
	return room === CREW
		? ({ to: '/', search } as const)
		: ({ to: '/room/$room', params: { room }, search } as const)
}

export const documentStatus = (document: DocumentSummaryType) =>
	document.at
		? `Revision ${document.revision} · ${document.byName}, ${dayLabel(document.at)}`
		: 'Not written yet'
