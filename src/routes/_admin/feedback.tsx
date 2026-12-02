import { type FormEvent, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { toastError, toastSuccess } from '@/components/ui/sonner'
import { cn } from '@/lib/utils'
import { displayName, isCrewKey, roomNames } from '../../../shared/crew'
import {
	feedbackKindLabel,
	feedbackOutcomeLabels,
	feedbackSecretName,
	type FeedbackItemType,
	type FeedbackProjectType,
} from '../../../shared/feedback'
import {
	feedbackQuery,
	startTriage,
	useRemoveFeedbackSource,
	useSaveFeedbackSource,
} from '@/lib/feedback'
import { formatCount, timeOrDay } from '@/lib/format'
import { CrewText } from '@/components/crew/crew-parts'
import { RefLink } from '@/components/crew/ref-links'
import { MobileSidebarButton } from '@/components/crew/crew-sidebar'

type FeedbackSearch = { all?: true }

export const Route = createFileRoute('/_admin/feedback')({
	validateSearch: (search: Record<string, unknown>): FeedbackSearch =>
		search.all === true || search.all === 'true' ? { all: true } : {},
	loaderDeps: ({ search }) => ({ open: !search.all }),
	loader: ({ context, deps }) =>
		context.queryClient.ensureQueryData(feedbackQuery(deps.open)),
	component: FeedbackPage,
})

function FeedbackPage() {
	const { all } = Route.useSearch()
	const { data: projects } = useSuspenseQuery(feedbackQuery(!all))

	return (
		<div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-6">
			<div className="flex flex-wrap items-end justify-between gap-4">
				<MobileSidebarButton />
				<div className="me-auto">
					<h1 className="text-2xl font-semibold">Feedback</h1>
					<p className="text-muted-foreground text-sm">
						What people send from inside each project's app. Ready Room reads it
						from the project each time this page loads, and keeps only the
						crew's triage.
					</p>
				</div>
				<div className="flex gap-1 rounded-2xl border p-1 text-sm">
					<FilterLink active={!all} all={false} label="Waiting" />
					<FilterLink active={!!all} all label="All" />
				</div>
			</div>
			{projects.length === 0 && (
				<p className="text-muted-foreground">
					Add a project on the Projects page to read its feedback.
				</p>
			)}
			{projects.map((project) => (
				<ProjectFeedback key={project.key} project={project} all={!!all} />
			))}
		</div>
	)
}

function ProjectFeedback({
	project,
	all,
}: {
	project: FeedbackProjectType
	all: boolean
}) {
	const atLeast = project.more ? 'at least ' : ''
	return (
		<section
			className="space-y-4"
			data-testid="admin-feedback-project"
			data-key={project.key}
		>
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div className="me-auto">
					<h2 className="text-lg font-semibold">{project.name}</h2>
					{project.source && !project.error && (
						<p className="text-muted-foreground text-sm">
							{atLeast}
							{formatCount(project.untriaged)} waiting for the crew to triage
						</p>
					)}
				</div>
				{project.source && (
					<TriageButton
						project={project.key}
						disabled={!!project.error || project.untriaged === 0}
					/>
				)}
			</div>
			{!project.source && (
				<p
					className="text-muted-foreground text-sm"
					data-testid="admin-feedback-no-source"
				>
					{project.name} has no feedback source. Set the address of its feedback
					endpoint below.
				</p>
			)}
			{project.error && (
				<p
					role="alert"
					className="bg-danger-50 border-danger-100 rounded border p-3 text-sm"
					data-testid="admin-feedback-error"
				>
					Could not read {project.name}'s feedback. {project.error}.
				</p>
			)}
			<SourceSettings project={project} />
			{project.more && (
				<p className="text-muted-foreground text-sm">
					{project.name} has more feedback than one load reads. Triage what is
					here, and the rest follows.
				</p>
			)}
			{project.source && !project.error && project.items.length === 0 && (
				<p className="text-muted-foreground" data-testid="admin-feedback-empty">
					{all ? 'Nobody has sent feedback yet.' : 'Nothing waits for triage.'}
				</p>
			)}
			{project.items.length > 0 && (
				<ul className="space-y-4">
					{project.items.map((item) => (
						<FeedbackCard key={item.id} item={item} />
					))}
				</ul>
			)}
		</section>
	)
}

function TriageButton({
	project,
	disabled,
}: {
	project: string
	disabled: boolean
}) {
	const triage = useMutation({
		mutationFn: () => startTriage(project),
		onSuccess: (count) =>
			toastSuccess(
				count
					? `${displayName('product-1')} is triaging ${count} items. Refresh in a few minutes to see the results.`
					: 'Nothing waits for triage.'
			),
		onError: (error) => toastError(error.message),
	})
	return (
		<Button
			variant="neutral"
			disabled={disabled || triage.isPending}
			onClick={() => triage.mutate()}
			data-testid="admin-feedback-triage-button"
		>
			Triage now
		</Button>
	)
}

// Where the project serves its feedback. The token is a Worker secret, so
// the page only names it and says whether it is set.
function SourceSettings({ project }: { project: FeedbackProjectType }) {
	const save = useSaveFeedbackSource(project.key)
	const remove = useRemoveFeedbackSource(project.key)
	const [url, setUrl] = useState(project.source?.url ?? '')
	const secret = project.source?.secret ?? feedbackSecretName(project.key)
	const id = `feedback-source-${project.key}`

	const submit = (event: FormEvent) => {
		event.preventDefault()
		save.mutate(url.trim(), {
			onSuccess: () => toastSuccess('Saved the feedback source'),
		})
	}

	return (
		<Collapsible defaultOpen={!project.source}>
			<CollapsibleTrigger
				className="text-primary-700 text-sm underline"
				data-testid="admin-feedback-source-toggle"
			>
				Feedback source
			</CollapsibleTrigger>
			<CollapsibleContent>
				<form
					onSubmit={submit}
					className="mt-3 space-y-3 rounded border p-4 text-sm"
					data-testid="admin-feedback-source"
				>
					<div className="space-y-1">
						<Label htmlFor={id}>Endpoint URL</Label>
						<Input
							id={id}
							type="url"
							inputMode="url"
							placeholder="https://example.com/api/feedback"
							value={url}
							onChange={(event) => setUrl(event.target.value)}
							data-testid="admin-feedback-source-url"
						/>
						{save.error && (
							<p
								role="alert"
								className="text-danger-700"
								data-testid="admin-feedback-source-error"
							>
								{save.error.message}
							</p>
						)}
					</div>
					<p className="text-muted-foreground">
						Ready Room sends the token in the Worker secret{' '}
						<code className="break-all">{secret}</code>, which is{' '}
						<span data-testid="admin-feedback-source-token">
							{project.source?.token_set ? 'set' : 'not set'}
						</span>
						. Set it with{' '}
						<code className="break-all">wrangler secret put {secret}</code>. The
						endpoint is described in docs/feedback-endpoint.md.
					</p>
					<div className="flex flex-wrap gap-2">
						<Button
							type="submit"
							disabled={save.isPending || !url.trim()}
							data-testid="admin-feedback-source-save"
						>
							Save
						</Button>
						{project.source && (
							<Button
								type="button"
								variant="neutral"
								disabled={remove.isPending}
								onClick={() =>
									remove.mutate(undefined, {
										onSuccess: () => setUrl(''),
										onError: (error) => toastError(error.message),
									})
								}
								data-testid="admin-feedback-source-remove"
							>
								Remove
							</Button>
						)}
					</div>
				</form>
			</CollapsibleContent>
		</Collapsible>
	)
}

function FilterLink({
	active,
	all,
	label,
}: {
	active: boolean
	all: boolean
	label: string
}) {
	return (
		<Link
			to="/feedback"
			search={all ? { all: true } : {}}
			data-testid="admin-feedback-filter"
			data-key={all ? 'all' : 'waiting'}
			className={cn(
				'rounded-2xl px-3 py-1',
				active ? 'bg-primary-100 font-medium' : 'hover:bg-neutral-100'
			)}
		>
			{label}
		</Link>
	)
}

function FeedbackCard({ item }: { item: FeedbackItemType }) {
	return (
		<li
			className="space-y-3 rounded border p-4"
			data-testid="admin-feedback-item"
			data-key={item.id}
		>
			<div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
				<span className="text-foreground font-medium">
					{feedbackKindLabel(item.kind)}
				</span>
				{item.lang && <span>{item.lang}</span>}
				<span className="break-all">
					{item.user ? `Sender ${item.user}` : 'Signed out'}
				</span>
				{item.page && <code className="text-xs break-all">{item.page}</code>}
				<span className="ms-auto">{timeOrDay(item.created_at)}</span>
			</div>
			<p className="break-words whitespace-pre-wrap">{item.message}</p>
			{item.link && (
				<a
					href={item.link}
					target="_blank"
					rel="noopener noreferrer"
					className="text-primary-700 text-sm underline"
					data-testid="admin-feedback-item-link"
				>
					Open in the project, to reply
				</a>
			)}
			{item.triage && (
				<div
					className="space-y-1 rounded bg-neutral-50 p-3 text-sm"
					data-testid="admin-feedback-triage"
				>
					<p className="font-medium">
						{feedbackOutcomeLabels[item.triage.outcome]}
						{item.triage.issue && (
							<>
								{' · '}
								<RefLink
									target={{
										kind: 'github',
										number: item.triage.issue,
										on: item.triage.repo ?? item.triage.project,
									}}
								>
									{`#${item.triage.issue}`}
								</RefLink>
							</>
						)}
						{' · '}
						{roomNames[item.triage.room]}
						{isCrewKey(item.triage.agent) &&
							` · ${displayName(item.triage.agent)}`}
					</p>
					{item.triage.note && <CrewText text={item.triage.note} />}
				</div>
			)}
		</li>
	)
}
