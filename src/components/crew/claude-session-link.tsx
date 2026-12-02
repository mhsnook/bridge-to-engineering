import { SquareTerminal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { claudeSessionUrl } from '@/lib/claude-session'

export function ClaudeSessionLink({
	prompt,
	repo,
	compact,
	className,
}: {
	prompt: string
	repo: string | null
	compact?: boolean
	className?: string
}) {
	const label = 'Start a Claude Code session'
	return (
		<a
			href={claudeSessionUrl({ prompt, repo })}
			target="_blank"
			rel="noreferrer"
			title={compact ? label : undefined}
			aria-label={compact ? label : undefined}
			className={cn(
				'text-muted-foreground hover:text-foreground inline-flex shrink-0 items-center gap-1 rounded text-xs',
				compact && '-m-1 p-1',
				className
			)}
			data-testid="claude-session-link"
		>
			<SquareTerminal className="size-3.5" aria-hidden />
			{!compact && 'Start in Claude Code'}
		</a>
	)
}
