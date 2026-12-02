import { READY_ROOM } from '../shared/crew'
import { sharedRun } from '../worker/crew/runs'
import {
	reportRequestText,
	type ReportRequestType,
} from '../worker/crew/weekly-facts'
import { deliver, roomFor } from './crew'

// Asks command-1 for this week's brief in the Ready Room's conversation,
// where the brief is posted, with the room's numbers for the week.
export async function requestBrief(attributes: Record<string, string>) {
	const facts = await (await roomFor()).briefFacts()
	await deliver(
		'command-1',
		'weekly.brief',
		`Write this week's brief with write_brief. The weekly meeting with the admin is due once the brief is in the Ready Room.\n\n${facts}`,
		{ ...attributes, room: READY_ROOM },
		sharedRun(READY_ROOM)
	)
}

// Asks command-2 for the pre-meeting reports, when a meeting starts without
// them. command-2 files them from its desk.
export const requestReport = (request: ReportRequestType) =>
	deliver('command-2', 'meeting.report', reportRequestText(request))
