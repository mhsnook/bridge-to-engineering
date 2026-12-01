import { describe, expect, it } from 'vitest'
import {
	crew,
	crewKeys,
	displayName,
	EVERYONE_HANDLES,
	handleOf,
	PlaceSchema,
	resolveHandle,
	placeOf,
	roomKeys,
	roomNames,
	roomOf,
	roomOfPlace,
} from '../../shared/crew'

describe('the roster', () => {
	it('gives every agent a room of its own, named for it', () => {
		expect(roomKeys).toEqual(crewKeys)
		for (const agent of crewKeys) {
			expect(roomOf(agent)).toBe(agent)
			expect(roomNames[agent]).toContain(crew[agent].name)
		}
	})

	it('puts the rank before the name', () => {
		const { rank, name } = crew['command-1']
		expect(displayName('command-1')).toBe(`${rank} ${name}`)
		expect(displayName('command-2')).toBe('Data')
	})

	it('keeps the everyone handles free of every handle, key and room', () => {
		const taken = [...crewKeys, ...crewKeys.map(handleOf), ...roomKeys].map(
			(name) => name.toLowerCase()
		)
		for (const handle of EVERYONE_HANDLES) {
			expect(taken).not.toContain(handle)
			expect(resolveHandle(handle)).toBeNull()
		}
	})
})

describe('places', () => {
	it('round-trips a room through its place', () => {
		for (const room of roomKeys) expect(roomOfPlace(placeOf(room))).toBe(room)
		expect(roomOfPlace('ready')).toBeNull()
	})

	it('refuses the places from before each agent had a room', () => {
		expect(PlaceSchema.safeParse('room:product-1').success).toBe(true)
		expect(PlaceSchema.safeParse('project:sunlo').success).toBe(true)
		expect(PlaceSchema.safeParse('room').success).toBe(false)
		expect(PlaceSchema.safeParse('room:product').success).toBe(false)
	})
})
