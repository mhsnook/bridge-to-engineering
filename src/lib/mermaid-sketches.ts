// A Mermaid node drawn with `img: "sketch:41"` shows that sketch's picture.
// These read the sketch nodes out of a diagram's source and put pictures in
// their place, before Mermaid draws it.

export type SketchNode = {
	node: string
	sketch: number
	title: string
	width?: number
	height?: number
}

const SKETCH_IMG = /img:\s*"sketch:(\d+)"/g
const NODE_START = /([\w-]+)@\{/g

const number = (text: string, name: string) => {
	const value = new RegExp(`\\b${name}:\\s*"?(\\d+(?:\\.\\d+)?)"?`).exec(
		text
	)?.[1]
	return value ? Number(value) : undefined
}

// The node an `img: "sketch:N"` at `index` belongs to: the last `id@{`
// before it, read to the end of the line. A label may hold a "}", so the
// node's own braces do not bound it.
function nodeAt(
	source: string,
	starts: ReadonlyArray<RegExpExecArray>,
	index: number,
	sketch: number
): SketchNode | null {
	const start = starts.findLast((node) => node.index < index)
	if (!start) return null
	const lineEnd = source.indexOf('\n', index)
	const text = source.slice(start.index, lineEnd === -1 ? undefined : lineEnd)
	return {
		node: start[1],
		sketch,
		title: /label:\s*"((?:[^"\\]|\\.)*)"/.exec(text)?.[1] || `Sketch ${sketch}`,
		width: number(text, 'w'),
		height: number(text, 'h'),
	}
}

// The sketch nodes, in the order the source names them.
export function sketchNodes(source: string): Array<SketchNode> {
	const starts = [...source.matchAll(NODE_START)]
	return [...source.matchAll(SKETCH_IMG)].flatMap(
		(match) => nodeAt(source, starts, match.index, Number(match[1])) ?? []
	)
}

// The sketches a diagram shows, each once, in the order the source names
// them.
export function sketchScreens(nodes: ReadonlyArray<SketchNode>) {
	const screens = new Map<number, { id: number; title: string }>()
	for (const { sketch, title } of nodes) {
		if (!screens.has(sketch)) screens.set(sketch, { id: sketch, title })
	}
	return [...screens.values()]
}

// A grey picture the size the node asks for, for a sketch that did not
// load. Mermaid sizes the node from the picture, so a wrong shape squashes it.
export const missingPicture = (width = 240, height = 150) =>
	'data:image/svg+xml,' +
	encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#d4d4d4"/></svg>`
	)

// Every `img: "sketch:N"` becomes its picture, or a grey one: Mermaid fails
// the whole diagram on one picture it cannot decode, such as "sketch:N".
export function withPictures(
	source: string,
	pictures: ReadonlyMap<number, string>
) {
	const starts = [...source.matchAll(NODE_START)]
	return source.replace(SKETCH_IMG, (_whole, id: string, index: number) => {
		const node = nodeAt(source, starts, index, Number(id))
		const picture =
			pictures.get(Number(id)) ?? missingPicture(node?.width, node?.height)
		return `img: "${picture}"`
	})
}

const MAX_REASON = 200

const clip = (text: string) =>
	text.length > MAX_REASON ? `${text.slice(0, MAX_REASON - 1)}…` : text

// One line on why a diagram did not draw, for the reader above its source.
export function failureReason(error: unknown): string {
	const { name, message } =
		error instanceof Error || error instanceof DOMException
			? error
			: { name: '', message: typeof error === 'string' ? error : '' }
	if (/dynamically imported module|importing a module script/i.test(message)) {
		return 'The diagram drawer did not load, probably because the app was updated. Reload the page to try again.'
	}
	if (name === 'EncodingError') return 'One of its pictures could not be read.'
	// Mermaid's line numbers run one past the block's own, so the reason
	// quotes the text it stopped at instead.
	if (/^Parse error on line \d+:/.test(message.trim())) {
		const lines = message.trim().split('\n')
		const near = lines[1]
			?.replace(/^\.\.\./, '')
			.trim()
			.slice(-40)
		const expected = lines.find((line) =>
			/^(Expecting|Unrecognized)/.test(line)
		)
		return clip(
			`Mermaid could not read it${near ? ` at "${near}"` : ''}${expected ? `. ${expected}` : '.'}`
		)
	}
	const first = message.split('\n').find((line) => line.trim())
	return first ? clip(first.trim()) : 'Mermaid gave no reason.'
}

// Mermaid sizes a diagram to fit its container, which shrinks a flow of
// sketches in a side panel to slivers. This stops it at `scale` of the size
// its source asked for, and the figure scrolls past that.
export function withMinimumScale(svg: string, scale: number) {
	const width = /<svg[^>]*\bviewBox="[-\d.]+ [-\d.]+ ([\d.]+) [\d.]+"/.exec(
		svg
	)?.[1]
	if (!width) return svg
	const minimum = `min-width: ${Math.round(Number(width) * scale)}px;`
	const root = /<svg[^>]*>/.exec(svg)?.[0] ?? ''
	const styled = /\sstyle="/.test(root)
		? root.replace(/\sstyle="/, ` style="${minimum} `)
		: root.replace(/^<svg/, `<svg style="${minimum}"`)
	return svg.replace(root, () => styled)
}
