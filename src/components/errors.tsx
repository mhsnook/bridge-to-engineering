import { TriangleAlert } from 'lucide-react'
import type { PropsWithChildren } from 'react'
import Callout from '@/components/ui/callout'

export function ShowError({
	show = null,
	className = '',
	children = null,
}: PropsWithChildren<{ show?: boolean | null; className?: string }>) {
	// if show is "false", don't show. if show is true, show it.
	// if show us not set, then show if there's content to show.
	if (show === false) return null
	if (show === null && !children) return null
	return (
		<Callout
			className={className}
			variant="problem"
			size="sm"
			alert
			Icon={DestructiveTriangle}
		>
			{children ?? `An unknown error has occurred (sorry)`}
		</Callout>
	)
}

function DestructiveTriangle() {
	return <TriangleAlert className="text-primary-500" aria-hidden={true} />
}
