import { describe, expect, it } from 'vitest'
import { dmSegmenter, type DmChunk } from './dm-stream'

const user = (submissionId: string): DmChunk => ({
	type: 'message-appended',
	message: { purpose: 'user', submissionId },
})
const signal = (submissionId: string): DmChunk => ({
	type: 'message-appended',
	message: { purpose: 'dispatch', submissionId },
})
const text = (delta: string): DmChunk => ({
	type: 'message-delta',
	kind: 'text',
	delta,
})
const settled = (submissionId: string): DmChunk => ({
	type: 'submission-settled',
	submissionId,
})

const run = (submission: string, chunks: Array<DmChunk>) => {
	const cut = dmSegmenter(submission)
	return chunks.flatMap((chunk) => cut.feed(chunk))
}

describe('dmSegmenter', () => {
	it('takes the text after its own user input until settlement', () => {
		expect(
			run('dm', [user('dm'), text('Hel'), text('lo'), settled('dm')])
		).toEqual([
			{ type: 'text', delta: 'Hel' },
			{ type: 'text', delta: 'lo' },
			{ type: 'end', text: 'Hello' },
		])
	})

	it('keeps the briefing the run appends to its own turn inside the reply', () => {
		const briefing: DmChunk = {
			type: 'message-appended',
			message: { purpose: 'dispatch', submissionId: 'dm' },
		}
		expect(
			run('dm', [user('dm'), briefing, text('Hi.'), settled('dm')])
		).toEqual([
			{ type: 'text', delta: 'Hi.' },
			{ type: 'end', text: 'Hi.' },
		])
	})

	it('ignores text written for a signal before the DM joined', () => {
		expect(
			run('dm', [
				signal('sig'),
				text('For the Ready Room.'),
				user('dm'),
				text('For you.'),
				settled('sig'),
				settled('dm'),
			])
		).toEqual([
			{ type: 'text', delta: 'For you.' },
			{ type: 'end', text: 'For you.' },
		])
	})

	it('ends at a signal that joins after the DM', () => {
		expect(
			run('dm', [user('dm'), text('Answer.'), signal('sig'), text('Other.')])
		).toEqual([
			{ type: 'text', delta: 'Answer.' },
			{ type: 'end', text: 'Answer.' },
		])
	})

	it('leaves the earlier of two quick DMs with nothing', () => {
		const chunks = [
			user('a'),
			user('b'),
			text('Both.'),
			settled('a'),
			settled('b'),
		]
		expect(run('a', chunks)).toEqual([{ type: 'end', text: '' }])
		expect(run('b', chunks).at(-1)).toEqual({ type: 'end', text: 'Both.' })
	})

	it('skips earlier DMs replayed from the start of the stream', () => {
		expect(
			run('new', [
				user('old'),
				text('Old reply.'),
				settled('old'),
				user('new'),
				text('New.'),
			])
		).toEqual([{ type: 'text', delta: 'New.' }])
	})

	it('keeps reasoning out of the reply', () => {
		const cut = dmSegmenter('dm')
		cut.feed(user('dm'))
		expect(
			cut.feed({ type: 'message-delta', kind: 'reasoning', delta: 'hmm' })
		).toEqual([])
		expect(cut.finish()).toEqual([{ type: 'end', text: '' }])
		expect(cut.finish()).toEqual([])
		expect(cut.ended).toBe(true)
	})

	it('starts a new paragraph for each model step', () => {
		expect(
			run('dm', [
				user('dm'),
				text('Let me check.'),
				{ type: 'message-completed' },
				text('It merged.'),
				settled('dm'),
			]).at(-1)
		).toEqual({ type: 'end', text: 'Let me check.\n\nIt merged.' })
	})

	it('does not end at an advisory that is not an input', () => {
		const advisory: DmChunk = {
			type: 'message-appended',
			message: { purpose: 'advisory' },
		}
		expect(
			run('dm', [user('dm'), text('A'), advisory, text('B'), settled('dm')]).at(
				-1
			)
		).toEqual({ type: 'end', text: 'AB' })
	})

	it('picks the reply up from a reset snapshot that holds the DM', () => {
		const reset: DmChunk = {
			type: 'conversation-reset',
			snapshot: {
				messages: [
					{ role: 'user', purpose: 'user', submissionId: 'dm' },
					{
						role: 'assistant',
						purpose: 'assistant',
						parts: [{ type: 'text', text: 'So far.' }],
					},
				],
			},
		}
		const cut = dmSegmenter('dm')
		const cuts = [reset, text(' More.'), settled('dm')].flatMap((c) =>
			cut.feed(c)
		)
		expect(cut.opened).toBe(true)
		expect(cuts.at(-1)).toEqual({ type: 'end', text: 'So far. More.' })
	})

	it('says when the stream never showed the DM', () => {
		const cut = dmSegmenter('dm')
		cut.feed(user('other'))
		cut.feed(settled('dm'))
		expect(cut.opened).toBe(false)
	})
})
