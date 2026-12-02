import { Children, createContext, useContext, type ReactNode } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
	documentRoomName,
	githubIssueUrl,
	isRoomKey,
	projectOfPlace,
	type SharedPlaceType,
} from '../../../shared/crew'
import { documentQuery, documentsQuery } from '@/lib/crew'
import { CREW, documentLinkOptions, documentStatus } from '@/lib/documents'
import { projectsQuery } from '@/lib/projects'
import { resolveGithubRef, type RefTarget } from '@/lib/refs'
import { GithubItemCard } from './github-log'
import { RefCard } from './ref-card'

const refLinkClass = 'text-primary-700 underline'

export function RefLink({
	target,
	children,
}: {
	target: RefTarget
	children: ReactNode
}) {
	switch (target.kind) {
		case 'doc':
			return <DocumentLink id={target.id}>{children}</DocumentLink>
		case 'github':
			return <GithubLink target={target}>{children}</GithubLink>
		case 'thread':
			return (
				<Link
					to="/room/$room"
					params={{ room: target.room }}
					search={{ thread: target.root }}
					className={refLinkClass}
					data-testid="crew-thread-link"
					data-key={target.root}
				>
					{Children.count(children) ? children : 'a thread'}
				</Link>
			)
		case 'room':
			return <RoomLink place={target.place}>{children}</RoomLink>
		default:
			return target satisfies never
	}
}

// Empty link text, as in `[](doc:3)`, shows the document's current name.
function DocumentLink({ id, children }: { id: number; children: ReactNode }) {
	const queryClient = useQueryClient()
	const { data: document } = useQuery({
		...documentsQuery(),
		select: (documents) => documents.find((item) => item.id === id),
	})
	const { room } = useParams({ strict: false })
	if (!document) return <>{children}</>
	return (
		<RefCard
			testId="crew-document-card"
			testKey={document.name}
			onOpen={() => void queryClient.prefetchQuery(documentQuery(id))}
			trigger={
				// Hovering opens the card; preloading the route on that hover
				// would fetch another room's whole log.
				<Link
					preload={false}
					{...documentLinkOptions(
						room && isRoomKey(room) ? room : CREW,
						document
					)}
					className={refLinkClass}
					data-testid="crew-document-link"
					data-key={document.name}
				>
					{Children.count(children) ? children : document.name}
				</Link>
			}
		>
			<p className="font-medium">{document.name}</p>
			<p className="text-muted-foreground mt-1">
				{documentRoomName(document.room)} · {documentStatus(document)}
			</p>
		</RefCard>
	)
}

function RoomLink({
	place,
	children,
}: {
	place: SharedPlaceType
	children: ReactNode
}) {
	const project = projectOfPlace(place)
	return project ? (
		<Link
			to="/project/$key"
			params={{ key: project }}
			className={refLinkClass}
			data-testid="crew-room-link"
			data-key={place}
		>
			{children}
		</Link>
	) : (
		<Link
			to="/"
			className={refLinkClass}
			data-testid="crew-room-link"
			data-key={place}
		>
			{children}
		</Link>
	)
}

// The project a bare "#854" belongs to: the project whose room the text was
// written in, or null where no one project applies. Without a provider it
// is the project room in the URL, which is where a message is written; a
// document provides null, since documents live in agents' rooms.
export const RefScope = createContext<string | null | undefined>(undefined)

// The link needs only the projects' repositories; the GitHub log loads
// inside the card.
function GithubLink({
	target,
	children,
}: {
	target: Extract<RefTarget, { kind: 'github' }>
	children: ReactNode
}) {
	const provided = useContext(RefScope)
	const { key } = useParams({ strict: false })
	const { data: projects } = useQuery(projectsQuery())
	const at =
		projects &&
		resolveGithubRef(
			target,
			projects,
			provided === undefined ? (key ?? null) : provided
		)
	if (!at) return <>{children}</>
	const { repo, number } = at
	return (
		<RefCard
			testId="crew-github-card"
			testKey={String(number)}
			trigger={
				<a
					href={githubIssueUrl(repo, number)}
					target="_blank"
					rel="noreferrer"
					className={refLinkClass}
					data-testid="crew-github-link"
					data-key={number}
				>
					{Children.count(children) ? children : `#${number}`}
				</a>
			}
		>
			<GithubItemCard number={number} repo={repo} />
		</RefCard>
	)
}
