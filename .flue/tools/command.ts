import { defineTool } from '@flue/runtime'
import * as v from 'valibot'
import {
	crewKeys,
	displayName,
	handleOf,
	resolveHandle,
} from '../../shared/crew'
import type { RunKey } from '../../worker/crew/runs'
import { roomFor, wake } from '../crew'
import { requestReport } from '../weekly'
import { assertBlocks, Text } from './posting'

// The weekly cycle, which the first officer runs.
export function firstOfficerTools() {
	const writeBrief = defineTool({
		name: 'write_brief',
		description:
			"Post this week's brief in the Ready Room, across every project: for each active project, where it stands against its focus and milestone, what moved, what is stuck and what waits on the admin; a line for each parked project; then what holds across projects, and the agenda for the weekly meeting. Give each active project its own part in `projects`, which goes in that project's room, and keep the cross-project view in `body`. The room adds its numbers after each text and links each project's part from the brief, so do not copy the numbers out.",
		input: v.object({
			title: v.pipe(Text, v.maxLength(140)),
			body: v.pipe(Text, v.maxLength(8000)),
			projects: v.optional(
				v.pipe(
					v.array(
						v.object({
							// A project's key, as the brief's numbers give it.
							project: v.pipe(v.string(), v.maxLength(60)),
							body: v.pipe(Text, v.maxLength(4000)),
						})
					),
					v.maxLength(10)
				),
				[]
			),
		}),
		durable: true,
		async run({ data, step }) {
			assertBlocks(data.body)
			for (const part of data.projects) assertBlocks(part.body)
			const posted = await step.do('brief', async () =>
				(await roomFor()).recordBrief(data)
			)
			if (!posted.ok) return posted.error
			return { output: { messageId: posted.messageId } }
		},
	})

	const startMeeting = defineTool({
		name: 'start_meeting',
		description:
			'Mark the weekly meeting as started, when the admin asks for it anywhere but the "Start the weekly meeting" button. Then open the meeting in the Ready Room with post_to_shared_room.',
		input: v.object({}),
		async run() {
			const start = await (await roomFor()).recordMeetingStart()
			if (!start.started) {
				return 'No weekly meeting is due: there is no brief since the last meeting.'
			}
			if (start.report) await requestReport(start.report)
			return start.report
				? `The meeting is marked as started, and ${displayName('command-2')} is writing the pre-meeting reports. Open the meeting in the Ready Room.`
				: 'The meeting is marked as started. Open it in the Ready Room.'
		},
	})

	const closeMeeting = defineTool({
		name: 'close_meeting',
		description:
			'End the weekly meeting with the admin, once they say it is done. Posts the minutes in the Ready Room, then one message to each crew member you name, with their directive: the priority in a sentence, and any suggested edits as a short list, each marked as a command or a suggestion.',
		input: v.object({
			minutes: v.pipe(Text, v.maxLength(6000)),
			directives: v.optional(
				v.array(
					v.object({
						// A handle, such as "data", as the roster in the prompt gives it.
						to: v.picklist(crewKeys.map(handleOf)),
						text: v.pipe(Text, v.maxLength(2000)),
					})
				),
				[]
			),
		}),
		durable: true,
		async run({ data, step }) {
			assertBlocks(data.minutes)
			const wakes = await step.do('close', async () =>
				(await roomFor()).closeMeeting({
					minutes: data.minutes,
					directives: data.directives.flatMap((directive) => {
						const to = resolveHandle(directive.to)
						return to ? [{ to, text: directive.text }] : []
					}),
				})
			)
			await step.do('wake', () =>
				wake(wakes, displayName('command-1')).then(() => true)
			)
			return 'The meeting is closed, and the minutes and directives are in the Ready Room.'
		},
	})

	return [writeBrief, startMeeting, closeMeeting]
}

// The science officer's playbook: the metrics the admin likes in each
// domain, and how they like charts drawn. It keeps the playbook itself; the
// admin can delete entries.
export function scienceOfficerTools(run: RunKey) {
	const notePlaybook = defineTool({
		name: 'note_playbook',
		description:
			'Add to your playbook. "metric": a metric the admin likes for a domain, such as retention (day-7 returners over signups) or library health. "chart": how they like charts, such as "line charts for anything over time; no pie charts". Note what their reactions tell you, and check the playbook before you choose metrics or draw.',
		input: v.object({
			kind: v.picklist(['metric', 'chart']),
			domain: v.optional(v.pipe(Text, v.maxLength(40))),
			text: v.pipe(Text, v.maxLength(300)),
		}),
		async run({ data }) {
			const id = await (
				await roomFor()
			).remember(
				'command-2',
				data.text,
				{ kind: data.kind, domain: data.domain ?? null },
				run
			)
			return { output: { id } }
		},
	})
	const fileReport = defineTool({
		name: 'file_report',
		description:
			"File the pre-meeting reports for this week's meeting, all in one call: one for each project you were asked about, each with the numbers behind the brief's agenda for that project, charts or tables where they help, and the caveats. Each goes in its project's room, folded to its title and opening lines, so lead with the finding. Only a project with a database reader gets one. Use this whenever the admin asks for a pre-meeting briefing too, so the meeting does not ask for a second one.",
		input: v.object({
			reports: v.pipe(
				v.array(
					v.object({
						// A project's key.
						project: v.pipe(v.string(), v.maxLength(60)),
						title: v.pipe(Text, v.maxLength(140)),
						body: v.pipe(Text, v.maxLength(12000)),
					})
				),
				v.minLength(1),
				v.maxLength(10)
			),
		}),
		durable: true,
		async run({ data, step }) {
			for (const report of data.reports) assertBlocks(report.body)
			const filed = await step.do('report', async () =>
				(await roomFor()).fileReport(data.reports)
			)
			if (!filed.ok) return filed.error
			// The reports first, then the first officer's read of them.
			await step.do('first-officer', () =>
				wake([filed.wake], displayName('command-2')).then(() => true)
			)
			return { output: { messageId: filed.wake.messageId } }
		},
	})
	return [notePlaybook, fileReport]
}
