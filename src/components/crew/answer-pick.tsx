import { useCallback, useState } from 'react'
import { ThumbsUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MessageFooter } from '@/components/ui/message'
import { toastError } from '@/components/ui/sonner'
import { Textarea } from '@/components/ui/textarea'
import type { SideBySideType } from '../../../shared/answers'
import type { CrewMessageType } from '../../../shared/crew'
import { usePickAnswer } from '@/lib/crew'

// Under each of the answers two or more agents posted to one of the admin's
// messages: "Liked this one", with an optional line of why. One pick per
// message; picking another answer moves it.
export function AnswerPick({
	answer,
	group,
}: {
	answer: CrewMessageType
	group: SideBySideType
}) {
	const pick = usePickAnswer()
	// Null until the admin starts liking this answer; then the why they type.
	const [why, setWhy] = useState<string | null>(null)
	// Stable, so typing does not refocus the box and scroll a phone back to it.
	const focus = useCallback((field: HTMLTextAreaElement | null) => {
		field?.focus()
	}, [])
	const picked = group.question.pick?.answer === answer.id
	const send = (choice: string | null, text?: string) =>
		pick.mutate(
			{ messageId: group.question.id, answer: choice, why: text },
			{
				onSuccess: () => setWhy(null),
				onError: (error) => toastError(error.message),
			}
		)

	if (picked) {
		const said = group.question.pick?.why
		return (
			<MessageFooter data-testid="crew-answer-liked" data-key={answer.id}>
				<ThumbsUp className="text-primary-700 size-3 shrink-0" />
				<span className="min-w-0">
					You liked this one{said ? `: “${said}”` : ''}
				</span>
				<button
					type="button"
					className="hover:text-foreground shrink-0 underline-offset-2 hover:underline"
					disabled={pick.isPending}
					data-testid="crew-answer-unlike"
					onClick={() => send(null)}
				>
					Take back
				</button>
			</MessageFooter>
		)
	}

	if (why !== null) {
		return (
			<form
				className="w-full max-w-md space-y-2"
				data-testid="crew-answer-why-form"
				onSubmit={(event) => {
					event.preventDefault()
					send(answer.id, why.trim() || undefined)
				}}
			>
				<Textarea
					value={why}
					onChange={(event) => setWhy(event.target.value)}
					placeholder="Why this one? Optional. Every agent that answered hears it."
					rows={2}
					aria-label="Why you liked it"
					data-testid="crew-answer-why"
					ref={focus}
				/>
				<div className="flex gap-1">
					<Button
						type="submit"
						size="sm"
						disabled={pick.isPending}
						data-testid="crew-answer-like-send"
					>
						Like it
					</Button>
					<Button
						type="button"
						size="sm"
						variant="ghost"
						onClick={() => setWhy(null)}
					>
						Cancel
					</Button>
				</div>
			</form>
		)
	}

	return (
		<MessageFooter>
			<button
				type="button"
				className="hover:text-foreground inline-flex items-center gap-1"
				data-testid="crew-answer-like"
				data-key={answer.id}
				onClick={() => setWhy('')}
			>
				<ThumbsUp className="size-3" />
				Liked this one
			</button>
		</MessageFooter>
	)
}
