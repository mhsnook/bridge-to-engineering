import { createFileRoute, Outlet } from '@tanstack/react-router'
import { meQuery } from '@/lib/session'
import { documentsQuery, useCrewLive } from '@/lib/crew'
import { CrewSidebar } from '@/components/crew/crew-sidebar'
import { MeetingBanner } from '@/components/crew/meeting-banner'

// `doc` is the id of the document the details panel shows.
type DetailsSearch = { doc?: number }

export const Route = createFileRoute('/_admin')({
	validateSearch: (search: Record<string, unknown>): DetailsSearch =>
		Number.isInteger(search.doc) ? { doc: search.doc as number } : {},
	beforeLoad: async ({ context }) => ({
		me: await context.queryClient.ensureQueryData(meQuery()),
	}),
	loader: ({ context }) =>
		context.queryClient.ensureQueryData(documentsQuery()),
	component: CrewLayout,
})

function CrewLayout() {
	return (
		<div className="flex h-dvh">
			<CrewLive />
			<aside className="hidden w-72 shrink-0 border-e bg-neutral-50 md:block">
				<CrewSidebar />
			</aside>
			<main className="flex min-w-0 flex-1 flex-col overflow-y-auto">
				<MeetingBanner />
				<Outlet />
			</main>
		</div>
	)
}

function CrewLive() {
	useCrewLive()
	return null
}
