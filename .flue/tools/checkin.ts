import { defineTool } from '@flue/runtime'
import * as v from 'valibot'
import { CHECKIN_SUMMARY_MAX, COACH, LOG_ENTRY_MAX } from '../../shared/checkin'
import { displayName, WEEKLY_PLAN_MAX } from '../../shared/crew'
import type { RunKey } from '../../worker/crew/runs'
import { roomFor } from '../crew'
import { assertBlocks, Text } from './posting'

// The morning check-in, which the first officer holds with the admin in a
// thread in its own room (README, "The morning check-in").
export function checkinTools(run: RunKey) {
	const checkIn = defineTool({
		name: 'check_in',
		description: `Start a morning check-in with the admin here, in your own room or a thread there, when they ask for one ("what have we got?", "morning, number one"). Returns what the room counted for it: where today is in the sprint calendar, each project's focus and open work, what moved since the last check-in, the cap on open milestones and epics, parked follow-ups and feedback waiting, the current weekly plan, the end of the attention log, and the admin's coach prompt, which you follow. A thread the admin started with the "Morning check-in" button already has all this in your briefing; call it there only to read the numbers again.`,
		input: v.object({}),
		async run() {
			const begun = await (await roomFor()).beginCheckin(COACH, run)
			return begun.ok ? begun.text : begun.error
		},
	})

	const endCheckIn = defineTool({
		name: 'end_checkin',
		description: `End the check-in once the admin agrees the plan. \`plan\` replaces the weekly plan, which every crew member reads at the top of every run: a Markdown list with an item for each day or pair of days, naming the project and the two or three items that matter (issues and pull requests as sunlo#12), an item for any break, then the advice, at most ${WEEKLY_PLAN_MAX} characters in all. \`log\` is this check-in's entry in the attention log: what shipped, what stayed open, signs of order or of thrash, and anything that fizzled; leave it out on a check-in with nothing to add. \`summary\` is one line for the Ready Room, which links the plan and this check-in.`,
		input: v.object({
			plan: v.pipe(Text, v.maxLength(WEEKLY_PLAN_MAX)),
			log: v.optional(v.pipe(Text, v.maxLength(LOG_ENTRY_MAX))),
			summary: v.pipe(Text, v.maxLength(CHECKIN_SUMMARY_MAX)),
		}),
		async run({ data }) {
			assertBlocks(data.plan, 'saved')
			if (data.log) assertBlocks(data.log, 'saved')
			const ended = await (
				await roomFor()
			).endCheckin({
				agent: COACH,
				run,
				plan: data.plan,
				log: data.log ?? null,
				summary: data.summary.replace(/\s+/g, ' '),
			})
			if (!ended.ok) return ended.error
			return `Saved [the weekly plan](${ended.plan})${ended.log ? ` and [the attention log](${ended.log})` : ''}, and posted a line in the Ready Room. Tell the admin the check-in is done; they close the thread. ${displayName(COACH)}'s plan is in every crew member's briefing from their next run.`
		},
	})

	return [checkIn, endCheckIn]
}
