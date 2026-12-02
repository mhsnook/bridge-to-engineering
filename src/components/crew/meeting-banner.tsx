import { useQuery } from '@tanstack/react-query'
import { Link, useMatchRoute } from '@tanstack/react-router'
import { CalendarClock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toastError } from '@/components/ui/sonner'
import { displayName, meetingDue } from '../../../shared/crew'
import { commandQuery, roomQuery, useStartMeeting } from '@/lib/crew'
import { dayLabel } from '@/lib/format'

// The weekly meeting's standing invitation. It shows from the moment the
// weekly brief lands until the meeting closes, wherever the admin is. The
// meeting itself happens in the Ready Room.
export function MeetingBanner() {
	const { data: room } = useQuery(roomQuery())
	const { data: command } = useQuery(commandQuery())
	const matchRoute = useMatchRoute()
	const inReadyRoom = !!matchRoute({ to: '/' })
	if (inReadyRoom || !room?.weekly.briefAt || !meetingDue(room.weekly)) {
		return null
	}
	const firstOfficer = displayName('command-1')
	return (
		<aside
			aria-label="Weekly meeting"
			data-testid="crew-meeting-banner"
			className="bg-primary-100 text-primary-900 flex flex-wrap items-center gap-3 px-4 py-2 text-sm"
		>
			<CalendarClock className="size-4 shrink-0" />
			<span className="me-auto">
				{command?.meetingStartedAt
					? `Your weekly meeting with ${firstOfficer} is under way in the Ready Room.`
					: `${firstOfficer}’s brief is ready (${dayLabel(room.weekly.briefAt)}), and your weekly meeting hasn’t happened yet.`}
			</span>
			<Button size="sm" asChild>
				<Link to="/" data-testid="crew-go-to-meeting">
					{command?.meetingStartedAt
						? 'Back to the meeting'
						: 'Go to the meeting'}
				</Link>
			</Button>
		</aside>
	)
}

// In the Ready Room, while the weekly meeting is due and not yet started,
// one tap starts it.
export function StartMeeting() {
	const { data: room } = useQuery(roomQuery())
	const { data: command } = useQuery(commandQuery())
	const start = useStartMeeting()
	if (!room || !meetingDue(room.weekly) || !command || command.meetingStartedAt)
		return null
	return (
		<Button
			size="sm"
			variant="soft"
			disabled={start.isPending}
			data-testid="room-start-meeting"
			onClick={() =>
				start.mutate(undefined, {
					onError: (error) => toastError(error.message),
				})
			}
		>
			Start the weekly meeting
		</Button>
	)
}
