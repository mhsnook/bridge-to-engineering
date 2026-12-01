import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useRouteContext, useRouterState } from '@tanstack/react-router'
import {
	BarChart3,
	FolderGit2,
	LogOut,
	Menu,
	MessageSquareText,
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
	displayName,
	isSharedPlace,
	principalOf,
	projectOfPlace,
	projectPlace,
	READY_ROOM,
	roomKeys,
	roomMembers,
	roomNames,
	type CrewMessageType,
	type RoomKey,
	type SharedPlaceType,
} from '../../../shared/crew'
import { isNewFor, isWorking, roomQuery, threadQuery } from '@/lib/crew'
import { projectsQuery } from '@/lib/projects'
import { AdminAvatar, AgentAvatar, RoomAvatar } from './crew-parts'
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
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	})
	// Sunlo's subject rooms from before there were projects. A room whose
	// officer never started held nothing.
	const legacy = roomKeys.filter((room) => crew[principalOf(room)].active)

	return (
		<nav aria-label="The crew" className="flex h-full flex-col">
			<div className="px-5 py-4 font-semibold">Bridge</div>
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
							here={pathname === `/project/${project.key}`}
							myAuthor={myAuthor}
							onNavigate={onNavigate}
						/>
					))}
				</SidebarSection>
				<SidebarSection title="Legacy">
					{legacy.map((room) => (
						<SubjectRoomItem
							key={room}
							room={room}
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
	here,
	myAuthor,
	onNavigate,
}: {
	place: SharedPlaceType
	name: string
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
			target={place}
			onNavigate={onNavigate}
		/>
	)
}

function SubjectRoomItem({
	room,
	here,
	myAuthor,
	onNavigate,
}: {
	room: RoomKey
	here: boolean
	myAuthor: string
	onNavigate?: () => void
}) {
	const { data: crewRoom } = useQuery(roomQuery())
	const { data: thread } = useQuery(threadQuery(room))
	const last = thread?.messages.at(-1)
	const members = roomMembers(room)
	const principal = principalOf(room)
	const working = members.filter((key) => isWorking(crewRoom?.statuses[key]))
	const active = crew[principal].active
	return (
		<SidebarItem
			avatar={<RoomAvatar room={room} />}
			name={roomNames[room]}
			preview={
				working.length
					? `${working.map(displayName).join(' and ')} working…`
					: last
						? previewOf(last, myAuthor)
						: active
							? members.map(displayName).join(' and ')
							: `${displayName(principal)} has not started yet`
			}
			when={last?.at}
			unread={
				here || !thread
					? 0
					: unreadCount(thread.messages, thread.seenAt, myAuthor)
			}
			cards={crewRoom?.openCards?.[room] ?? 0}
			dim={!active}
			target={room}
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
				activeOptions={{ exact: true, includeSearch: false }}
				className="flex items-center gap-3 rounded-2xl px-3 py-2 hover:bg-neutral-100 data-[status=active]:bg-neutral-200"
			>
				{avatar}
				<span className="min-w-0 flex-1">
					<span className="flex items-baseline justify-between gap-2">
						<span className="truncate font-semibold">{name}</span>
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
