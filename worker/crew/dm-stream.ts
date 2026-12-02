// Cuts one DM's reply out of an agent's `memory` conversation stream.
//
// A response in `memory` can absorb several inputs: a DM that arrives while
// a shared-room signal runs joins that response, and the other way round.
// Flue reads back the whole response as one text, so the reply to a DM is
// the text that follows that DM's own user input in the stream, up to the
// next input or the end of the response.

// The chunk fields this reads, from Flue's ConversationStreamChunk.
export type DmChunk =
	| {
			type: 'message-appended'
			message: { purpose: string; submissionId?: string }
	  }
	| { type: 'message-delta'; kind: 'text' | 'reasoning'; delta: string }
	| { type: 'submission-settled'; submissionId: string }
	| { type: string }

export type DmCut =
	| { type: 'text'; delta: string }
	| { type: 'end'; text: string }

export function dmSegmenter(submission: string) {
	let state: 'before' | 'open' | 'ended' = 'before'
	let text = ''
	const end = (): Array<DmCut> => {
		if (state === 'ended') return []
		state = 'ended'
		return [{ type: 'end', text: text.trim() }]
	}
	return {
		get ended() {
			return state === 'ended'
		},
		feed(chunk: DmChunk): Array<DmCut> {
			if (state === 'ended') return []
			if (chunk.type === 'message-appended' && 'message' in chunk) {
				// The read may replay the conversation from its start, so only
				// this submission's own user input opens the segment.
				if (state === 'before') {
					const own =
						chunk.message.purpose === 'user' &&
						chunk.message.submissionId === submission
					if (own) state = 'open'
					return []
				}
				// The <crew-context> the run appends to its own input is part of
				// this submission; another delivery joining the response is not.
				if (chunk.message.submissionId === submission) return []
				return end()
			}
			if (
				chunk.type === 'message-delta' &&
				'kind' in chunk &&
				chunk.kind === 'text' &&
				state === 'open'
			) {
				text += chunk.delta
				return [{ type: 'text', delta: chunk.delta }]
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
