import { openingLines } from '../../shared/blocks'
import { answerers } from '../../shared/answers'
import {
	displayName,
	isCrewKey,
	type AnswerPickType,
	type CrewKey,
	type CrewMessageType,
} from '../../shared/crew'

// Of the admin's messages one run received in a room, oldest first, the one
// an agent's post answers: the earliest it has not answered yet, else the
// latest.
export const answering = (
	asked: ReadonlyArray<{ id: string; answered: number | boolean }>
): string | null =>
	(asked.find((message) => !message.answered) ?? asked.at(-1))?.id ?? null

export type PickContext = {
	question: CrewMessageType
	answers: Array<CrewMessageType>
	// The shared room's name, as "the Ready Room".
	room: string
}

const QUOTE_MAX = 160

const asked = (context: PickContext) =>
	`their message in ${context.room} ("${openingLines(context.question.body, QUOTE_MAX)}")`

// What one agent that answered hears about the admin's pick, after "The
// admin ". The same pick always gives the same text, so a note the agent has
// not read yet can be found and replaced.
export function pickNote(
	agent: CrewKey,
	pick: AnswerPickType,
	context: PickContext
): string | null {
	const answer = context.answers.find((a) => a.id === pick.answer)
	if (!answer || !isCrewKey(answer.author)) return null
	const why = pick.why ? ` Why: "${pick.why}".` : ''
	const learn =
		' A pick is feedback on the answer, not a verdict on you. If it shows a lasting preference of theirs, propose a charter entry with propose_charter'
	if (answer.author === agent) {
		return `liked your answer to ${asked(context)}, of the answers the crew posted side by side.${why}${learn}`
	}
	return `liked ${displayName(answer.author)}'s answer to ${asked(context)} over yours: "${openingLines(answer.body, QUOTE_MAX)}".${why}${learn}`
}

export function takenBackNote(
	agent: CrewKey,
	pick: AnswerPickType,
	context: PickContext
): string | null {
	const answer = context.answers.find((a) => a.id === pick.answer)
	if (!answer || !isCrewKey(answer.author)) return null
	const whose =
		answer.author === agent ? 'your' : `${displayName(answer.author)}'s`
	return `took back their pick of ${whose} answer to ${asked(context)}`
}

// The notes the agents that answered hear when the admin picks an answer,
// changes their pick, or takes it back. `unheard` removes an agent's note
// that its next run has not read yet, and says whether there was one: a
// note nobody read is replaced instead of followed by a correction.
export function pickNotes(
	input: PickContext & {
		previous: AnswerPickType | null
		next: AnswerPickType | null
	},
	unheard: (agent: CrewKey, note: string) => boolean
): Array<{ agent: CrewKey; note: string }> {
	const { previous, next } = input
	return answerers(input.answers).flatMap((agent) => {
		const old = previous && pickNote(agent, previous, input)
		const heard = !!old && !unheard(agent, old)
		const note = next
			? pickNote(agent, next, input)
			: heard && previous
				? takenBackNote(agent, previous, input)
				: null
		return note ? [{ agent, note }] : []
	})
}
