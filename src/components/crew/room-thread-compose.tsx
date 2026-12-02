import { useState } from 'react'
import { ComposeBar } from '@/components/ui/compose-bar'
import { toastError } from '@/components/ui/sonner'
import { displayName, type RoomKey } from '../../../shared/crew'
import { usePostToThread } from '@/lib/crew'
import { VoiceControls } from './voice-controls'
import { AttachImageButton, DraftImageStrip, useDraftImages } from './images'

// The officer who runs the room answers unless the message names someone
// who works there with them.
export function RoomThreadCompose({
	room,
	myAuthor,
}: {
	room: RoomKey
	myAuthor: string
}) {
	const [draft, setDraft] = useState('')
	const post = usePostToThread(room, myAuthor)
	const draftImages = useDraftImages()
	// The box clears at once; a refused message comes back into it, unless
	// the admin has started the next one.
	const send = (body: string) => {
		const images = draftImages.take()
		setDraft('')
		post.mutate(
			{ body, images },
			{
				onError: (error) => {
					toastError(error.message)
					setDraft((current) => current || body)
					draftImages.restore(images)
				},
			}
		)
	}
	return (
		<div className="mx-auto w-full max-w-3xl space-y-2 px-4 pt-2 pb-3">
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
					</>
				}
				placeholder={`Message ${displayName(room)}`}
				inputTestId="room-compose-input"
				sendTestId="room-compose-send"
			/>
		</div>
	)
}
