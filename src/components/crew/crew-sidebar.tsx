import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useRouteContext, useRouterState } from '@tanstack/react-router'
import {
	BarChart3,
	FolderGit2,
	LogOut,
	Menu,
	MessageSquareText,
	Settings,
} from 'lucide-react'
import { signOut } from '@/lib/session'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
	Sheet,
	SheetContent,
	SheetTitle,
	SheetTrigger,
} from '@/components/ui/sheet'
import {
	adminAuthor,
	crew,
	isSharedPlace,
	projectOfPlace,
	projectPlace,
	READY_ROOM,
	roomKeys,
	roomNames,
	type CrewKey,
	type CrewMessageType,
	type RoomKey,
	type SharedPlaceType,
} from '../../../shared/crew'
import {
	inOwnRoom,
	threadUnread,
	isNewFor,
	isWorkingIn,
	roomQuery,
	threadQuery,
} from '@/lib/crew'
import { projectsQuery } from '@/lib/projects'
import { focusQuery } from '@/lib/focus'
import { AdminAvatar, AgentAvatar } from './crew-parts'
import { shortWhen } from '@/lib/format'

// Zero until the admin first opens the timeline: a room they have never
// read shows no count, however much is in it.
const unreadCount = (
	messages: Array<CrewMessageType>,
	seenAt: string | null,
	myAuthor: string
) => messages.filter((m) => isNewFor(m, seenAt, myAuthor)).length

const previewOf = (message: CrewMessageType, myAuthor: string) =>
	`${message.author === myAuthor ? 'You' : message.authorName}: ${message.card?.title ?? (message.body || imagesNote(message.images.length))}`

const imagesNote = (count: number) =>
	count === 1 ? 'an image' : `${count} images`

export function CrewSidebar({ onNavigate }: { onNavigate?: () => void }) {
	const { me } = useRouteContext({ from: '/_admin' })
	const email = me.email
	const myAuthor = adminAuthor(me.uid)
	const { data: projects } = useQuery(projectsQuery())
	const { data: focus } = useQuery(focusQuery())
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	})
	return (
		<nav aria-label="The crew" className="flex h-full flex-col">
			<div className="px-5 py-4 font-semibold">Ready Room</div>
			<div className="flex-1 space-y-3 overflow-y-auto px-2">
				<ul className="space-y-1">
					<SharedRoomItem
						place={READY_ROOM}
						name="Ready Room"
						here={pathname === '/'}
						myAuthor={myAuthor}
						onNavigate={onNavigate}
					/>
				</ul>
				<SidebarSection title="Projects">
					{(projects ?? []).map((project) => (
						<SharedRoomItem
							key={project.key}
							place={projectPlace(project.key)}
							name={project.name}
							parked={focus?.some(
								(item) =>
									item.project === project.key && item.state === 'parked'
							)}
							here={pathname === `/project/${project.key}`}
							myAuthor={myAuthor}
							onNavigate={onNavigate}
						/>
					))}
				</SidebarSection>
				<SidebarSection title="Direct messages">
					{roomKeys.map((room) => (
						<AgentRoomItem
							key={room}
							agent={room}
							here={pathname === `/room/${room}`}
							myAuthor={myAuthor}
							onNavigate={onNavigate}
						/>
					))}
				</SidebarSection>
			</div>
			<div className="space-y-2 border-t px-4 py-3 text-sm">
				<div className="flex flex-wrap gap-x-4 gap-y-1">
					<Link
						to="/projects"
						onClick={onNavigate}
						data-testid="projects-link"
						className="text-muted-foreground hover:text-foreground flex items-center gap-1"
					>
						<FolderGit2 className="size-4" /> Projects
					</Link>
					<Link
						to="/activity"
						onClick={onNavigate}
						className="text-muted-foreground hover:text-foreground flex items-center gap-1"
					>
						<BarChart3 className="size-4" /> Activity
					</Link>
					<Link
						to="/feedback"
						onClick={onNavigate}
						data-testid="admin-feedback-link"
						className="text-muted-foreground hover:text-foreground flex items-center gap-1"
					>
						<MessageSquareText className="size-4" /> Feedback
					</Link>
				</div>
				<div className="flex items-center gap-2">
					<AdminAvatar name={email} />
					<span className="text-muted-foreground min-w-0 flex-1 truncate">
						{email}
					</span>
					<Button variant="ghost" size="icon" asChild>
						<Link
							to="/settings"
							onClick={onNavigate}
							aria-label="Settings"
							title="Settings"
							data-testid="settings-link"
						>
							<Settings />
						</Link>
					</Button>
					<Button
						variant="ghost"
						size="icon"
						aria-label="Sign out"
						onClick={signOut}
					>
						<LogOut />
					</Button>
				</div>
			</div>
		</nav>
	)
}

function SidebarSection({
	title,
	children,
}: {
	title: string
	children: ReactNode
}) {
	return (
		<section>
			<h2 className="text-muted-foreground px-3 pb-1 text-xs font-semibold tracking-wide uppercase">
				{title}
			</h2>
			<ul className="space-y-1">{children}</ul>
		</section>
	)
}

function SharedRoomItem({
	place,
	name,
	parked = false,
	here,
	myAuthor,
	onNavigate,
}: {
	place: SharedPlaceType
	name: string
	parked?: boolean
	here: boolean
	myAuthor: string
	onNavigate?: () => void
}) {
	const { data: room } = useQuery(roomQuery(place))
	const messages = room?.messages ?? []
	const last = messages.at(-1)
	return (
		<SidebarItem
			avatar={<AgentAvatar agent="crew" />}
			name={name}
			preview={
				last ? previewOf(last, myAuthor) : 'Nobody has said anything yet'
			}
			when={last?.at}
			unread={here ? 0 : unreadCount(messages, room?.seenAt ?? null, myAuthor)}
			parked={parked}
			target={place}
			onNavigate={onNavigate}
		/>
	)
}

function AgentRoomItem({
	agent,
	here,
	myAuthor,
	onNavigate,
}: {
	agent: CrewKey
	here: boolean
	myAuthor: string
	onNavigate?: () => void
}) {
	const { data: crewRoom } = useQuery(roomQuery())
	const { data: thread } = useQuery(threadQuery(agent))
	const last = thread?.messages.at(-1)
	const { active } = crew[agent]
	return (
		<SidebarItem
			avatar={<AgentAvatar agent={agent} />}
			name={roomNames[agent]}
			preview={
				isWorkingIn(crewRoom?.statuses[agent], inOwnRoom)
					? 'Working…'
					: last
						? previewOf(last, myAuthor)
						: active
							? crew[agent].title
							: 'Has not started yet'
			}
			when={last?.at}
			unread={
				here || !thread
					? 0
					: unreadCount(thread.messages, thread.seenAt, myAuthor) +
						thread.threads.reduce(
							(sum, one) =>
								sum +
								threadUnread(one, thread.replies[one.root.id] ?? [], myAuthor),
							0
						)
			}
			cards={crewRoom?.openCards?.[agent] ?? 0}
			dim={!active}
			target={agent}
			onNavigate={onNavigate}
		/>
	)
}

function SidebarItem({
	avatar,
	name,
	preview,
	when,
	unread,
	cards = 0,
	dim = false,
	parked = false,
	target,
	onNavigate,
}: {
	avatar: ReactNode
	name: string
	preview: string
	when?: string
	unread: number
	// Cards that wait on the admin.
	cards?: number
	dim?: boolean
	// A project's room whose project the admin has parked.
	parked?: boolean
	target: RoomKey | SharedPlaceType
	onNavigate?: () => void
}) {
	return (
		<li>
			<Link
				{...sidebarLink(target)}
				onClick={onNavigate}
				data-testid="crew-sidebar-item"
				data-key={target}
				data-parked={parked || undefined}
				activeOptions={{ exact: true, includeSearch: false }}
				className={cn(
					'flex items-center gap-3 rounded-2xl px-3 py-2 hover:bg-neutral-100 data-[status=active]:bg-neutral-200',
					parked && 'opacity-60'
				)}
			>
				{avatar}
				<span className="min-w-0 flex-1">
					<span className="flex items-baseline justify-between gap-2">
						<span className="truncate font-semibold">{name}</span>
						{parked && (
							<span className="me-auto shrink-0 text-xs text-neutral-600">
								parked
							</span>
						)}
						{when && (
							<span className="shrink-0 text-xs text-neutral-600">
								{shortWhen(when)}
							</span>
						)}
					</span>
					<span className="flex items-center justify-between gap-2">
						<span
							className={cn(
								'text-neutral-600 truncate text-sm',
								dim && 'italic'
							)}
						>
							{preview.replaceAll('**', '').replace(/\s+/g, ' ')}
						</span>
						<span className="flex shrink-0 gap-1">
							{cards > 0 && (
								<span
									className="border-primary-700 text-primary-800 rounded-full border px-1.5 text-xs font-semibold"
									title={`${cards} ${cards === 1 ? 'card waits' : 'cards wait'} on you`}
									data-testid="crew-sidebar-cards"
								>
									{cards}
								</span>
							)}
							{unread > 0 && (
								<span
									className="bg-primary-700 text-paper rounded-full px-1.5 text-xs font-semibold"
									title={`${unread} unread`}
									data-testid="crew-sidebar-unread"
								>
									{unread}
								</span>
							)}
						</span>
					</span>
				</span>
			</Link>
		</li>
	)
}

const sidebarLink = (target: RoomKey | SharedPlaceType) => {
	if (target === READY_ROOM) return { to: '/' as const }
	const project = projectOfPlace(target)
	return project && isSharedPlace(target)
		? { to: '/project/$key' as const, params: { key: project } }
		: { to: '/room/$room' as const, params: { room: target as RoomKey } }
}

// The sidebar folds away below the md breakpoint; page headers show this
// button instead.
export function MobileSidebarButton() {
	const [open, setOpen] = useState(false)
	return (
		<Sheet open={open} onOpenChange={setOpen}>
			<SheetTrigger
				render={
					<Button
						variant="ghost"
						size="icon"
						aria-label="Open the crew list"
						className="md:hidden"
					/>
				}
			>
				<Menu />
			</SheetTrigger>
			<SheetContent side="left" className="w-80 bg-neutral-50 p-0">
				<SheetTitle className="sr-only">The crew</SheetTitle>
				<CrewSidebar onNavigate={() => setOpen(false)} />
			</SheetContent>
		</Sheet>
	)
}
