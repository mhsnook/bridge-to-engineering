import { useState } from 'react'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MessageScroller } from '@/components/ui/message-scroller'
import {
	adminAuthor,
	READY_ROOM,
	crewKeys,
	type ProjectType,
	type SharedPlaceType,
} from '../../../shared/crew'
import { conversationShownIn, isWorkingIn, roomQuery } from '@/lib/crew'
import { CREW } from '@/lib/documents'
import { AgentAvatar, WorkingMarker } from './crew-parts'
import { LiveRuns, useRunParts } from './run-steps'
import { MobileSidebarButton } from './crew-sidebar'
import { SidePanelSlot } from './side-panel'
import { DetailsPanel, useDetailsPanel } from './details-panel'
import { RoomCompose } from './room-compose'
import { RoomTimeline } from './room-timeline'
import { TakeToThreadMenu } from './dm-thread'

// A room the whole crew reads: the Ready Room, or one project's room.
export function SharedRoom({
	place,
	project,
	name,
	about,
	uid,
}: {
	place: SharedPlaceType
	// Null in the Ready Room.
	project: ProjectType | null
	name: string
	// One line under the name, and the empty room's text.
	about: string
	uid: string
}) {
	const { data: room } = useSuspenseQuery(roomQuery(place))
	// Captured once, so the "New since" line stays put while the admin reads.
	const [newSince] = useState(room.seenAt)
	const details = useDetailsPanel()
	const shown = conversationShownIn(place)
	const working = crewKeys.filter((key) =>
		isWorkingIn(room.statuses[key], shown)
	)
	const runs = useRunParts(room.messages, crewKeys, shown)
	const liveSteps = runs.live.reduce((sum, run) => sum + run.steps.length, 0)
	const myAuthor = adminAuthor(uid)

	return (
		<div className="flex h-full min-h-0">
			<section className="@container flex min-w-0 flex-1 flex-col">
				<header className="flex items-center gap-2 border-b px-4 py-3 @3xl:gap-3">
					<MobileSidebarButton />
					<AgentAvatar agent="crew" />
					<div className="me-auto min-w-0">
						<h1 className="truncate leading-tight font-semibold">{name}</h1>
						<p className="text-muted-foreground truncate text-xs">{about}</p>
					</div>
					<Button
						variant="ghost"
						data-testid="details-button"
						className="@max-sm:px-2.5"
						aria-pressed={details.open}
						onClick={details.toggle}
					>
						<Info /> <span className="@max-sm:sr-only">Details</span>
					</Button>
				</header>
				<MessageScroller
					dependency={room.messages.length + working.length + liveSteps}
				>
					{room.messages.length ? (
						<RoomTimeline
							messages={room.messages}
							myAuthor={myAuthor}
							newSince={newSince}
							runs={runs}
							messageExtra={(message) =>
								message.receipt ? null : <TakeToThreadMenu message={message} />
							}
						/>
					) : (
						<div
							className="mx-auto max-w-md space-y-3 px-4 pt-[15dvh] text-center"
							data-testid="shared-room-empty"
						>
							<div className="flex justify-center gap-1">
								{crewKeys.map((key) => (
									<AgentAvatar key={key} agent={key} size="sm" />
								))}
							</div>
							<h2 className="text-xl font-semibold">{name}</h2>
							<p className="text-muted-foreground text-sm">
								{about} The whole crew reads this room. Write @ and a name to
								ask someone. A message that ends in “...” waits for your next
								one.
							</p>
						</div>
					)}
					<WorkingMarker agents={working} />
					<LiveRuns runs={runs.live} />
				</MessageScroller>
				<RoomCompose place={place} myAuthor={myAuthor} />
			</section>
			{details.open && (place === READY_ROOM || project) && (
				<SidePanelSlot>
					<DetailsPanel room={CREW} project={project} onClose={details.close} />
				</SidePanelSlot>
			)}
		</div>
	)
}
