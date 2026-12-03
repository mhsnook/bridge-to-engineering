import { createRoot } from 'react-dom/client'
import { Tldraw, type Editor } from 'tldraw'
import { createMermaidDiagram, MermaidDiagramError } from '@tldraw/mermaid'
import 'tldraw/tldraw.css'

const PADDING = 16

// An editor has to be mounted for tldraw to lay out and export shapes, so
// one is mounted offscreen for each drawing and removed after it.
async function withEditor<T>(draw: (editor: Editor) => Promise<T>) {
	const host = document.createElement('div')
	host.style.cssText =
		'position:fixed;left:-10000px;top:0;width:1200px;height:800px;pointer-events:none'
	host.setAttribute('aria-hidden', 'true')
	document.body.append(host)
	const root = createRoot(host)
	try {
		const editor = await new Promise<Editor>((resolve) => {
			root.render(<Tldraw hideUi onMount={resolve} />)
		})
		return await draw(editor)
	} finally {
		root.unmount()
		host.remove()
	}
}

// A data URL of the diagram drawn as tldraw shapes, or null for a kind of
// diagram tldraw cannot turn into shapes (gantt, pie, class, ER).
export function drawWithTldraw(source: string, dark: boolean) {
	return withEditor(async (editor) => {
		try {
			await createMermaidDiagram(editor, source)
		} catch (error) {
			if (error instanceof MermaidDiagramError && error.type === 'unsupported')
				return null
			throw error
		}
		await editor.fonts.loadRequiredFontsForCurrentPage()
		const exported = await editor.getSvgString(
			[...editor.getCurrentPageShapeIds()],
			{ padding: PADDING, background: false, darkMode: dark }
		)
		if (!exported) throw new Error('tldraw drew nothing')
		// An <img> runs no script, whatever the labels say.
		return {
			url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(exported.svg)}`,
			width: exported.width,
			height: exported.height,
		}
	})
}
