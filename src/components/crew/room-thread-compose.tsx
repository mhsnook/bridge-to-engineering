import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { MessageSquarePlus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ComposeBar } from '@/components/ui/compose-bar'
import { toastError } from '@/components/ui/sonner'
import {
	displayName,
	meetingDue,
	type RoomKey,
	type WeeklyType,
} from '../../../shared/crew'
import {
	commandQuery,
	usePostToThread,
	useStartMeeting,
	useStartThread,
} from '@/lib/crew'
import { useOpenThread } from './dm-thread'
import { VoiceControls } from './voice-controls'
import { AttachImageButton, DraftImageStrip, useDraftImages } from './images'

// The officer who runs the room answers unless the message names someone
// who works there with them. In the first officer's room, while the weekly meeting
// is due and not yet started, one tap starts it.
export function RoomThreadCompose({
	room,
	weekly,
	myAuthor,
}: {
	room: RoomKey
	weekly: WeeklyType
	myAuthor: string
}) {
	const [draft, setDraft] = useState('')
	// The next message starts a thread instead of going in the room.
	const [threadMode, setThreadMode] = useState(false)
	const post = usePostToThread(room, myAuthor)
	const startThread = useStartThread()
	const openThread = useOpenThread()
	const draftImages = useDraftImages()
	// The box clears at once; a refused message comes back into it, unless
	// the admin has started the next one.
	const send = (body: string) => {
		const images = draftImages.take()
		setDraft('')
		const onError = (error: Error) => {
			toastError(error.message)
			setDraft((current) => current || body)
			draftImages.restore(images)
		}
		if (threadMode) {
			startThread.mutate(
				{ room, start: { from: 'compose' }, body, images },
				{
					onSuccess: (thread) => {
						setThreadMode(false)
						openThread(room, thread.root.id)
					},
					onError,
				}
			)
			return
		}
		post.mutate({ body, images }, { onError })
	}
	return (
		<div className="mx-auto w-full max-w-3xl space-y-2 px-4 pt-2 pb-3">
			{room === 'command-1' && !draft && <StartMeeting weekly={weekly} />}
			<ComposeBar
				value={draft}
				onValueChange={setDraft}
				onSend={send}
				{...draftImages.formProps}
				busy={draftImages.adding > 0}
				canSendEmpty={draftImages.images.length > 0}
				topSlot={
					<DraftImageStrip
						slots={draftImages.slots}
						onRemove={draftImages.remove}
					/>
				}
				startSlot={
					<>
						<AttachImageButton onFiles={draftImages.add} />
						<VoiceControls setDraft={setDraft} />
						<Button
							type="button"
							variant="ghost"
							size="icon"
							aria-label="Start a thread"
							aria-pressed={threadMode}
							title="Start a thread"
							data-testid="room-compose-thread"
							className={cn(threadMode && 'bg-primary-100 text-primary-700')}
							onClick={() => setThreadMode((on) => !on)}
						>
							<MessageSquarePlus />
						</Button>
					</>
				}
				placeholder={
					threadMode
						? `Start a thread with ${displayName(room)}`
						: `Message ${displayName(room)}`
				}
				inputTestId="room-compose-input"
				sendTestId="room-compose-send"
			/>
		</div>
	)
}

function StartMeeting({ weekly }: { weekly: WeeklyType }) {
	const { data: command } = useQuery(commandQuery())
	const start = useStartMeeting()
	if (!meetingDue(weekly) || !command || command.meetingStartedAt) return null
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
