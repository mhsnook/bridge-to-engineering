import { Bubble } from '@/components/ui/bubble'
import {
	Message,
	MessageAvatar,
	MessageContent,
	MessageHeader,
} from '@/components/ui/message'
import { displayName, type CrewKey } from '../../../shared/crew'
import { useDmLive } from '@/lib/crew'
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
