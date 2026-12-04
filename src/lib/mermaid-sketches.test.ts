import { describe, expect, it } from 'vitest'
import {
	withMinimumScale,
	failureReason,
	missingPicture,
	sketchNodes,
	sketchScreens,
	withPictures,
} from './mermaid-sketches'

// A flow document as Keiko writes it.
const flow = `flowchart LR
  s25@{ img: "sketch:25", label: "1. Ready Room · General", pos: "b", w: 240, h: 150, constraint: "on" }
  s26@{ img: "sketch:26", label: "2. DM + thread tab", pos: "b", w: 240, h: 150, constraint: "on" }
  s27@{ img: "sketch:27", label: "3. Thread brief (gear)", pos: "b", w: 240, h: 150, constraint: "on" }
  s25 -- "Open the thread tab" --> s26
  s26 -- "Click the gear" --> s27`

describe('sketchNodes', () => {
	it('reads each sketch node with its label and size', () => {
		expect(sketchNodes(flow)).toEqual([
			{
				node: 's25',
				sketch: 25,
				title: '1. Ready Room · General',
				width: 240,
				height: 150,
			},
			{
				node: 's26',
				sketch: 26,
				title: '2. DM + thread tab',
				width: 240,
				height: 150,
			},
			{
				node: 's27',
				sketch: 27,
				title: '3. Thread brief (gear)',
				width: 240,
				height: 150,
			},
		])
	})

	it('finds a node whose label holds a brace, with img after it', () => {
		const [node] = sketchNodes(
			'flowchart LR\n  a@{ label: "1. {gear}", img: "sketch:7", w: 120, h: 260 }'
		)
		expect(node).toEqual({
			node: 'a',
			sketch: 7,
			title: '1. {gear}',
			width: 120,
			height: 260,
		})
	})

	it('reads unquoted sizes and leaves out ones not given', () => {
		const [quoted, bare] = sketchNodes(
			'flowchart LR\n  a@{ img: "sketch:1", w: "120", h: "260" }\n  b@{ img: "sketch:2" }'
		)
		expect(quoted).toMatchObject({ width: 120, height: 260 })
		expect(bare).toEqual({
			node: 'b',
			sketch: 2,
			title: 'Sketch 2',
			width: undefined,
			height: undefined,
		})
	})
})

describe('sketchScreens', () => {
	it('lists each sketch once, in source order, by its first label', () => {
		const nodes = sketchNodes(
			'flowchart LR\n  a@{ img: "sketch:5", label: "First" }\n  b@{ img: "sketch:3", label: "Second" }\n  c@{ img: "sketch:5", label: "Again" }'
		)
		expect(sketchScreens(nodes)).toEqual([
			{ id: 5, title: 'First' },
			{ id: 3, title: 'Second' },
		])
	})
})

describe('withPictures', () => {
	it('puts each picture in place of its sketch', () => {
		const drawn = withPictures(
			flow,
			new Map([
				[25, 'data:image/jpeg;base64,AAA'],
				[26, 'data:image/jpeg;base64,BBB'],
				[27, 'data:image/jpeg;base64,CCC'],
			])
		)
		expect(drawn).toContain('s25@{ img: "data:image/jpeg;base64,AAA", label')
		expect(drawn).toContain('s27@{ img: "data:image/jpeg;base64,CCC", label')
		expect(drawn).not.toContain('sketch:')
		// Only the pictures change.
		expect(drawn.split('\n')).toHaveLength(flow.split('\n').length)
		expect(drawn).toContain('s25 -- "Open the thread tab" --> s26')
	})

	it('draws a sketch that did not load grey, at the size its node asks for', () => {
		const drawn = withPictures(
			flow,
			new Map([[25, 'data:image/jpeg;base64,AAA']])
		)
		expect(drawn).not.toContain('sketch:')
		expect(drawn).toContain(`s26@{ img: "${missingPicture(240, 150)}"`)
		expect(
			withPictures(
				'flowchart LR\n  a@{ img: "sketch:9", w: 120, h: 260 }',
				new Map()
			)
		).toContain(missingPicture(120, 260))
	})

	it('leaves no sketch behind, even outside a node it can read', () => {
		expect(
			withPictures('flowchart LR\n  img: "sketch:4"', new Map())
		).not.toContain('sketch:')
	})
})

describe('failureReason', () => {
	it('quotes where Mermaid stopped and what it expected for a parse error', () => {
		const error = new Error(
			"Parse error on line 4:\n...}s25 -- \"x\" -> s26\n---------------------^\nExpecting 'LINK', 'UNICODE_TEXT', 'EDGE_TEXT', got '1'"
		)
		expect(failureReason(error)).toBe(
			"Mermaid could not read it at \"}s25 -- \"x\" -> s26\". Expecting 'LINK', 'UNICODE_TEXT', 'EDGE_TEXT', got '1'"
		)
	})

	it('says to reload when Mermaid itself did not load', () => {
		expect(
			failureReason(
				new TypeError(
					'Failed to fetch dynamically imported module: https://example.com/assets/mermaid.core-abc.js'
				)
			)
		).toMatch(/Reload the page/)
	})

	it('says a picture could not be read when one did not decode', () => {
		expect(
			failureReason(
				new DOMException('The source image cannot be decoded.', 'EncodingError')
			)
		).toBe('One of its pictures could not be read.')
	})

	it('keeps any other error to its first line, clipped', () => {
		expect(failureReason(new Error('\nSomething broke\nmore detail'))).toBe(
			'Something broke'
		)
		expect(failureReason('x'.repeat(500))).toHaveLength(200)
		expect(failureReason(undefined)).toBe('Mermaid gave no reason.')
	})
})

describe('withMinimumScale', () => {
	it("adds a minimum width to the diagram's own style", () => {
		const svg =
			'<svg id="mermaid-1" width="100%" xmlns="http://www.w3.org/2000/svg" style="max-width: 1621.5px;" viewBox="-8 -8 1621.5 210"><g style="x"></g></svg>'
		expect(withMinimumScale(svg, 0.6)).toBe(
			'<svg id="mermaid-1" width="100%" xmlns="http://www.w3.org/2000/svg" style="min-width: 973px; max-width: 1621.5px;" viewBox="-8 -8 1621.5 210"><g style="x"></g></svg>'
		)
	})

	it('adds a style to a diagram without one', () => {
		expect(withMinimumScale('<svg viewBox="0 0 100 50"></svg>', 0.5)).toBe(
			'<svg style="min-width: 50px;" viewBox="0 0 100 50"></svg>'
		)
	})

	it('leaves an SVG without a view box alone', () => {
		const svg = '<svg width="100%"></svg>'
		expect(withMinimumScale(svg, 0.6)).toBe(svg)
	})
})
