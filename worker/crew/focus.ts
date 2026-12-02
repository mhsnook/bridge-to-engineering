import { FocusStateSchema, type FocusType } from '../../shared/focus'

// A row of the room's `focus` table.
export type FocusRow = {
	project: string
	state: string
	stance: string
	milestone: string | null
	updated_at: string
}

export const toFocus = (row: FocusRow): FocusType => ({
	project: row.project,
	state: FocusStateSchema.catch('active').parse(row.state),
	stance: row.stance,
	milestone: row.milestone,
	updatedAt: row.updated_at,
})

// A project's focus with the project's name, for a briefing.
export type BriefedFocusType = FocusType & { name: string }

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

const focusLine = (focus: BriefedFocusType) =>
	[
		`- ${focus.name} (\`${focus.project}\`).`,
		focus.milestone ? `Milestone: ${oneLine(focus.milestone)}.` : '',
		focus.stance
			? `Stance: ${oneLine(focus.stance)}`
			: focus.state === 'parked'
				? 'No stance given.'
				: '',
	]
		.filter(Boolean)
		.join(' ')

// What a run woken in a project's room is told about that project first.
function wokenInText(focus: BriefedFocusType) {
	const stance = oneLine(focus.stance)
	if (focus.state === 'parked') {
		return stance
			? `This run was woken in ${focus.name}'s room, and the admin has parked ${focus.name}. The admin's stance on it, which is your instruction here: ${stance}\nDo what the stance says and no more. Anything it does not cover waits until the admin makes ${focus.name} active again; say so in the room rather than starting on it.`
			: `This run was woken in ${focus.name}'s room, and the admin has parked ${focus.name} without a stance. Answer what is asked, start no new work on ${focus.name}, and say that it is parked.`
	}
	return stance
		? `This run was woken in ${focus.name}'s room. ${focus.name} is active, and the admin's stance on it, which is your instruction here: ${stance}`
		: ''
}

// The "Focus" section of every briefing: which projects the admin is working
// on now and how to treat each. `wokenIn` is the project whose room woke the
// run, if one did.
export function focusText(
	focus: ReadonlyArray<BriefedFocusType>,
	wokenIn: string | null = null
) {
	const heading = '## Focus: which projects the admin is working on now'
	if (!focus.some((item) => item.updatedAt)) {
		return `${heading}\n\nThe admin has not set a focus yet, so every project is active.`
	}
	const here = focus.find((item) => item.project === wokenIn)
	const active = focus.filter((item) => item.state === 'active')
	const parked = focus.filter((item) => item.state === 'parked')
	return [
		heading,
		(here && wokenInText(here)) || '',
		"The admin keeps this. Each project's stance is the admin's standing instruction for that project: follow it whenever the work touches that project, in its room or anywhere else, without being told again. Only the admin changes the focus. If you think a project should be active or parked, or a stance should change, say so to the admin.",
		`Active:\n${active.map(focusLine).join('\n') || '(none)'}`,
		`Parked:\n${parked.map(focusLine).join('\n') || '(none)'}`,
	]
		.filter(Boolean)
		.join('\n\n')
}
