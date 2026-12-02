import { useSuspenseQuery } from '@tanstack/react-query'
import { Bubble } from '@/components/ui/bubble'
import { toastError } from '@/components/ui/sonner'
import {
	Message,
	MessageAvatar,
	MessageContent,
	MessageHeader,
} from '@/components/ui/message'
import { displayName, type CrewKey } from '../../../shared/crew'
import { streamingQuery, useDmLive, useSetStreaming } from '@/lib/crew'
import { AgentAvatar, CrewText } from './crew-parts'

// The agent's reply as it streams, under the timeline. The saved message
// takes its place when the reply ends.
export function StreamingReply({
	agent,
	thread = null,
}: {
	agent: CrewKey
	// A thread in the agent's room, by its first message.
	thread?: string | null
}) {
	const live = useDmLive(agent, thread)
	if (!live) return null
	return (
		<div className="mx-auto max-w-3xl px-4 pb-4">
			<Message align="start" data-testid="crew-streaming-reply">
				<MessageAvatar>
					<AgentAvatar agent={agent} size="sm" />
				</MessageAvatar>
				<MessageContent>
					<MessageHeader>
						<span className="text-foreground font-semibold">
							{displayName(agent)}
						</span>
					</MessageHeader>
					<Bubble
						variant="muted"
						align="start"
						className="max-w-full min-w-0 whitespace-normal @md:max-w-[80%]"
					>
						<CrewText text={live.text} />
					</Bubble>
				</MessageContent>
			</Message>
		</div>
	)
}

// A live reply's length, for the scroller to follow it.
export const useStreamingLength = (
	agent: CrewKey,
	thread: string | null = null
) => useDmLive(agent, thread)?.text.length ?? 0

// The switch for streamed replies in an agent's own room. Off, a message
// reaches the agent as before and the reply arrives whole.
export function StreamingSetting({ agent }: { agent: CrewKey }) {
	const { data: on } = useSuspenseQuery(streamingQuery(agent))
	const setStreaming = useSetStreaming(agent)
	return (
		<div className="flex items-start gap-2 pt-2 text-sm">
			<input
				id={`streaming-${agent}`}
				type="checkbox"
				checked={on}
				disabled={setStreaming.isPending}
				aria-label="Stream replies in this room"
				data-testid="streaming-switch"
				className="mt-0.5"
				onChange={(event) =>
					setStreaming.mutate(event.target.checked, {
						onError: (error) => toastError(error.message),
					})
				}
			/>
			<label htmlFor={`streaming-${agent}`}>
				Stream replies in this room: your message joins {displayName(agent)}
				&apos;s running conversation, and you watch the answer as it is written.
			</label>
		</div>
	)
}
