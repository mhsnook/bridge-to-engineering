// Cuts one DM's reply out of an agent's `memory` conversation stream.
//
// A response in `memory` can absorb several inputs: a DM that arrives while
// a ritual or a card's answer runs joins that response, and the other way
// round. Flue reads back the whole response as one text, so the reply to a
// DM is the text that follows that DM's own user input in the stream, up to
// the next input or the end of the response.

type DmMessage = {
	role?: string
	purpose: string
	submissionId?: string
	parts?: Array<{ type: string; text?: string }>
}

// The chunk fields this reads, from Flue's ConversationStreamChunk.
export type DmChunk =
	| { type: 'message-appended'; message: DmMessage }
	| { type: 'message-delta'; kind: 'text' | 'reasoning'; delta: string }
	| { type: 'message-completed' }
	| { type: 'submission-settled'; submissionId: string }
	| {
			type: 'conversation-reset'
			snapshot: {
				messages: Array<DmMessage>
				settlements?: Array<{ submissionId: string }>
			}
	  }
	| { type: string }

export type DmCut =
	| { type: 'text'; delta: string }
	| { type: 'end'; text: string }

// An input to the conversation: a user turn or a delivered signal, not the
// assistant's own text or a runtime advisory.
const isInput = (message: DmMessage) =>
	message.purpose === 'user' || message.purpose === 'dispatch'

export function dmSegmenter(submission: string) {
	let state: 'before' | 'open' | 'ended' = 'before'
	let opened = false
	let text = ''
	// A model step ended; the next step's text starts a new paragraph.
	let stepEnded = false
	const own = (message: DmMessage) =>
		message.purpose === 'user' && message.submissionId === submission
	const open = () => {
		state = 'open'
		opened = true
	}
	const end = (): Array<DmCut> => {
		if (state === 'ended') return []
		state = 'ended'
		return [{ type: 'end', text: text.trim() }]
	}
	const add = (delta: string): Array<DmCut> => {
		const piece = stepEnded && text.trim() ? `\n\n${delta}` : delta
		stepEnded = false
		text += piece
		return [{ type: 'text', delta: piece }]
	}
	return {
		get ended() {
			return state === 'ended'
		},
		// Whether the stream ever showed this DM. A read that ends without it
		// has no reply to save.
		get opened() {
			return opened
		},
		feed(chunk: DmChunk): Array<DmCut> {
			if (state === 'ended') return []
			if (chunk.type === 'conversation-reset' && 'snapshot' in chunk) {
				const { messages, settlements = [] } = chunk.snapshot
				const at = messages.findIndex(own)
				if (state === 'before' && at !== -1) {
					open()
					for (const message of messages.slice(at + 1)) {
						if (message.role !== 'assistant') continue
						const written = (message.parts ?? [])
							.flatMap((part) =>
								part.type === 'text' ? [part.text ?? ''] : []
							)
							.join('')
						if (written) add(written)
					}
				}
				const settled = settlements.some((s) => s.submissionId === submission)
				return settled && opened ? end() : []
			}
			if (chunk.type === 'message-appended' && 'message' in chunk) {
				// The read may replay the conversation from its start, so only
				// this submission's own user input opens the segment.
				if (state === 'before') {
					if (own(chunk.message)) open()
					return []
				}
				// The <crew-context> the run appends to its own input carries
				// this submission; another delivery joining the response does not.
				const joined =
					isInput(chunk.message) && chunk.message.submissionId !== submission
				return joined ? end() : []
			}
			if (chunk.type === 'message-completed' && state === 'open') {
				stepEnded = true
				return []
			}
			if (
				chunk.type === 'message-delta' &&
				'kind' in chunk &&
				chunk.kind === 'text' &&
				state === 'open'
			) {
				return add(chunk.delta)
			}
			if (
				chunk.type === 'submission-settled' &&
				'submissionId' in chunk &&
				chunk.submissionId === submission
			) {
				return end()
			}
			return []
		},
		// The read finished or failed without a settlement chunk.
		finish: end,
	}
}
