// SPIKE (issue #4), not product code. Runs Flue's Node runtime with pi-ai's
// faux model to watch a user turn and a signal share one conversation.
// Run: node spike/streamed-dm/join.mjs
import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
	init,
	observe,
	useAgentFinish,
	useAgentStart,
	useDelivery,
	useModel,
	useTool,
} from '@flue/runtime'
import { start } from '@flue/runtime/node'
import * as v from 'valibot'

// pi-ai is Flue's dependency, not ours: load it from beside @flue/runtime.
const flueDir = realpathSync('node_modules/@flue/runtime')
const pi = await import(
	pathToFileURL(join(flueDir, '../../@earendil-works/pi-ai/dist/index.js')).href
)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const t0 = Date.now()
const log = (...a) => console.log(String(Date.now() - t0).padStart(5), ...a)

const faux = pi.fauxProvider({
	provider: 'faux',
	models: [{ id: 'm', contextWindow: 100_000 }],
	tokensPerSecond: 40,
})

// What the model saw since its last answer, in one line.
const lastInputs = (context) => {
	const out = []
	for (let i = context.messages.length - 1; i >= 0; i--) {
		const m = context.messages[i]
		if (m.role === 'assistant') break
		const text =
			typeof m.content === 'string'
				? m.content
				: m.content.map((c) => c.text ?? `[${c.type}]`).join('')
		out.unshift(`${m.role}:${text.replace(/\s+/g, ' ').slice(0, 70)}`)
	}
	return out
}
// Scripted model: a signal makes it call slow_tool first; anything else
// gets a streamed text answer naming what it saw.
faux.setResponses(
	Array.from({ length: 40 }, () => (context) => {
		const seen = lastInputs(context)
		log('  model call sees', JSON.stringify(seen))
		const last = seen.at(-1) ?? ''
		if (last.includes('<shared-room-message') && !last.includes('toolResult'))
			return pi.fauxAssistantMessage([
				pi.fauxText('Checking. '),
				pi.fauxToolCall('slow_tool', { ms: 1500 }),
			])
		return pi.fauxAssistantMessage(
			`Answering ${seen.length} new input(s): ${seen.map((s) => s.slice(0, 30)).join(' | ')}`
		)
	})
)

function Spike() {
	useModel('faux/m')
	const delivery = useDelivery()
	useTool({
		name: 'slow_tool',
		description: 'Waits',
		input: v.object({ ms: v.number() }),
		run: async ({ ms }) => {
			await sleep(ms)
			return 'waited'
		},
	})
	useAgentStart(() => log('  useAgentStart for', delivery.kind, delivery.body))
	useAgentFinish(() => log('  useAgentFinish'))
	return 'You are a spike.'
}
Spike.agentName = 'spike'

let deltas = 0
observe((e) => {
	if (e.type === 'text_delta') return void deltas++
	if (e.type.startsWith('submission_'))
		log(e.type, e.submissionId.slice(-6), e.kind ?? e.outcome ?? '')
})

await start({ agents: [Spike], providers: [faux.provider] })
const signal = (body) => ({
	kind: 'signal',
	type: 'shared-room.message',
	tagName: 'shared-room-message',
	body,
})

async function scenario(name, first, second, gapMs) {
	console.log(`\n== ${name}`)
	const handle = init(Spike, { id: name })
	const chunks = []
	const a = await handle.dispatch({ message: first })
	const readA = handle.read(a, { onEvent: (c) => chunks.push(c) })
	let b
	if (second) {
		await sleep(gapMs)
		b = await handle.dispatch({ message: second })
	}
	const replyA = await readA
	log('reply to first :', JSON.stringify(replyA.text))
	if (b) {
		const replyB = await handle.read(b)
		log('reply to second:', JSON.stringify(replyB.text))
	}
	// The chunk sequence, with runs of deltas folded, to see where each
	// input lands among the reply's parts.
	const seq = []
	for (const c of chunks) {
		const id = (c.messageId ?? c.message?.id ?? '').slice(-4)
		const tag =
			c.type === 'message-appended'
				? `appended(${c.message.role}:${c.message.parts
						.map((p) => p.text ?? '')
						.join('')
						.slice(0, 24)})`
				: c.type === 'message-delta'
					? 'delta'
					: c.type
		const item = id ? `${tag}@${id}` : tag
		if (seq.at(-1)?.item === item) seq.at(-1).n++
		else seq.push({ item, n: 1 })
	}
	log(
		'chunks:',
		seq.map((s) => (s.n > 1 ? `${s.item}x${s.n}` : s.item)).join(' -> ')
	)
	log('text_delta events so far:', deltas)
}

// 1. The admin types in the DM while a shared-room signal's run is in a tool.
await scenario(
	'A-user-joins-signal',
	signal('hi from the Ready Room'),
	'DM: hello',
	400
)
// 2. A shared-room signal arrives while a DM reply is streaming.
await scenario(
	'B-signal-joins-user',
	'DM: write me a long answer',
	signal('ready room ping'),
	300
)
// 3. A DM user turn alone.
await scenario('C-user-alone', 'DM: just you', null, 0)
process.exit(0)
