import { defineTool } from '@flue/runtime'
import * as v from 'valibot'
import type { CrewKey } from '../../shared/crew'
import { STATUS_LINE_MAX } from '../../shared/weekly'
import type { RunKey } from '../../worker/crew/runs'
import { roomFor } from '../crew'
import { Text } from './posting'

// The agent's one line on where its work stands, which the weekly brief
// quotes with its date, so nobody is woken to give a status.
export function statusLineTools(agent: CrewKey, run: RunKey) {
	const setStatusLine = defineTool({
		name: 'set_status_line',
		description: `Replace your status line: one line on where your work stands this week, such as "Onboarding epic: 3 of 5 steps merged; waiting on the admin for the copy". The weekly brief quotes it with the day you set it, so set it when that changes, not on every run. At most ${STATUS_LINE_MAX} characters.`,
		input: v.object({
			text: v.pipe(Text, v.maxLength(STATUS_LINE_MAX)),
		}),
		async run({ data }) {
			const text = data.text.replace(/\s+/g, ' ')
			await (await roomFor()).setStatusLine(agent, text, run)
			return 'Saved.'
		},
	})
	return [setStatusLine]
}
