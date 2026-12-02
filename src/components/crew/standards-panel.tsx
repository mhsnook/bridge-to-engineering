import { type FormEvent, Fragment, useState } from 'react'
import { useSuspenseQuery } from '@tanstack/react-query'
import { CalendarClock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { toastError } from '@/components/ui/sonner'
import { cn } from '@/lib/utils'
import { dayLabel } from '@/lib/format'
import { projectsQuery } from '@/lib/projects'
import {
	standardsQuery,
	useAddStandard,
	useEditStandard,
	useSetAdoption,
	useSweep,
} from '@/lib/standards'
import { activeCrew, displayName, type ProjectType } from '../../../shared/crew'
import {
	ADOPTION_NOTE_MAX,
	adoptionLabels,
	adoptionOf,
	canSweep,
	isOpen,
	projectStanding,
	reviewOverdue,
	STANDARD_DETECT_MAX,
	STANDARD_NAME_MAX,
	STANDARD_NOTES_MAX,
	STANDARD_RULE_MAX,
	STANDARD_TEMPLATE_MAX,
	standingLine,
	untouched,
	type AdoptionStateType,
	type AdoptionType,
	type StandardType,
} from '../../../shared/standards'
import { Empty, Section } from './workspace-parts'

// The room keeps review days in UTC, so "overdue" is judged in UTC too.
const today = () => new Date().toISOString().slice(0, 10)

const states: Array<AdoptionStateType> = [
	'meets',
	'delegated',
	'differs',
	'not-yet',
]

const stateClasses: Record<AdoptionStateType, string> = {
	meets: 'border-success-300 bg-success-100 text-success-900',
	delegated: 'border-info-300 bg-info-100 text-info-900',
	differs: 'border-warning-300 bg-warning-100 text-warning-900',
	'not-yet': 'border-dashed text-muted-foreground',
}

const sweepers = activeCrew.filter(canSweep)

// The Ready Room's details, and the settings page: every standard, and
// every repository of every project against each one in force.
export function StandardsPanel() {
	const { data } = useSuspenseQuery(standardsQuery())
	const { data: projects } = useSuspenseQuery(projectsQuery())
	const [adding, setAdding] = useState(false)
	const inForce = data.standards.filter((s) => s.status === 'in-force')
	const retired = data.standards.filter((s) => s.status === 'retired')
	const proposed = data.standards.filter((s) => s.status === 'proposed')
	return (
		<Section title="Fleet standards">
			<div className="space-y-4" data-testid="standards-panel">
				<p className="text-muted-foreground text-sm">
					Practices every repository should adopt. Each repository meets a
					standard, delegates it, differs from it with your sign-off, or has not
					got to it yet. Every agent reads a line for each project, and the
					standards of a project's room when it is woken there.
				</p>
				{inForce.length > 0 && (
					<AdoptionGrid
						standards={inForce}
						adoption={data.adoption}
						projects={projects}
						titled
					/>
				)}
				{inForce.length ? (
					<ul className="space-y-3">
						{inForce.map((standard) => (
							<li key={standard.id}>
								<StandardCard
									standard={standard}
									adoption={data.adoption}
									projects={projects}
								/>
							</li>
						))}
					</ul>
				) : (
					<Empty>No standards in force yet.</Empty>
				)}
				{proposed.length > 0 && (
					<p
						className="text-muted-foreground text-sm"
						data-testid="standards-proposed"
					>
						{proposed.length === 1
							? `"${proposed[0].name}" waits on its card in ${proposed[0].proposedBy ? `${displayName(proposed[0].proposedBy)}'s room` : "an agent's room"}.`
							: `${proposed.length} proposed standards wait on their cards in the agents' rooms.`}
					</p>
				)}
				{adding ? (
					<div className="bg-card rounded border p-3">
						<StandardForm onDone={() => setAdding(false)} />
					</div>
				) : (
					<Button
						variant="dashed-w-full"
						onClick={() => setAdding(true)}
						data-testid="standard-new"
					>
						New standard
					</Button>
				)}
				{retired.length > 0 && (
					<details data-testid="standards-retired">
						<summary className="text-muted-foreground cursor-pointer text-sm">
							Retired · {retired.length}
						</summary>
						<ul className="mt-2 space-y-3">
							{retired.map((standard) => (
								<li key={standard.id}>
									<StandardCard
										standard={standard}
										adoption={data.adoption}
										projects={projects}
									/>
								</li>
							))}
						</ul>
					</details>
				)}
			</div>
		</Section>
	)
}

// A project's room's details: its repositories against each standard, and
// why any of them differs, beside the project's charter.
export function ProjectStandardsPanel({ project }: { project: ProjectType }) {
	const { data } = useSuspenseQuery(standardsQuery())
	const inForce = data.standards.filter((s) => s.status === 'in-force')
	const differs = inForce.flatMap((standard) =>
		project.repos.flatMap((repo) => {
			const row = adoptionOf(data.adoption, standard.id, repo)
			return row?.state === 'differs' ? [{ standard, row }] : []
		})
	)
	return (
		<Section title={`${project.name} and the fleet standards`}>
			<div className="space-y-3" data-testid="project-standards">
				<p className="text-muted-foreground text-sm">
					How each of {project.name}'s repositories stands on the standards you
					keep in the Ready Room's details. A run woken in this room reads them
					all.
				</p>
				{!project.repos.length ? (
					<Empty>Add a repository on the Projects page first.</Empty>
				) : inForce.length ? (
					<AdoptionGrid
						standards={inForce}
						adoption={data.adoption}
						projects={[project]}
					/>
				) : (
					<Empty>No standards in force yet.</Empty>
				)}
				{differs.length > 0 && (
					<div className="space-y-1">
						<h3 className="text-sm font-semibold">
							Where {project.name} differs
						</h3>
						<ul className="space-y-2 text-sm" data-testid="project-differs">
							{differs.map(({ standard, row }) => (
								<li key={`${standard.id}-${row.repo}`}>
									<DiffersLine standard={standard} row={row} />
								</li>
							))}
						</ul>
					</div>
				)}
			</div>
		</Section>
	)
}

function DiffersLine({
	standard,
	row,
}: {
	standard: StandardType
	row: AdoptionType
}) {
	const overdue = reviewOverdue(row, today())
	return (
		<p data-testid="differs-line" data-overdue={overdue || undefined}>
			<span className="font-medium">{standard.name}</span>
			<span className="text-muted-foreground"> on {row.repo}: </span>
			{row.note}{' '}
			{row.reviewAt && (
				<span
					className={cn(
						'whitespace-nowrap',
						overdue ? 'text-danger-700 font-medium' : 'text-muted-foreground'
					)}
				>
					{overdue
						? `Review overdue since ${row.reviewAt}`
						: `Review on ${row.reviewAt}`}
				</span>
			)}
		</p>
	)
}

// Repositories down the side, standards across the top. It scrolls sideways
// inside its own box when the standards outgrow the panel.
function AdoptionGrid({
	standards,
	adoption,
	projects,
	titled = false,
}: {
	standards: Array<StandardType>
	adoption: Array<AdoptionType>
	projects: Array<ProjectType>
	titled?: boolean
}) {
	const listed = projects.filter((project) => project.repos.length)
	const day = today()
	if (!listed.length) {
		return <Empty>No project lists a repository yet.</Empty>
	}
	return (
		<div className="-mx-1 overflow-x-auto" data-testid="standards-grid">
			<table className="border-separate border-spacing-1 text-sm">
				<thead>
					<tr>
						<th className="bg-background sticky left-0 z-10 text-start font-normal">
							<span className="sr-only">Repository</span>
						</th>
						{standards.map((standard) => (
							<th
								key={standard.id}
								scope="col"
								title={standard.rule}
								className="max-w-28 min-w-20 truncate px-1 text-start text-xs font-semibold"
								data-testid="standards-grid-column"
							>
								{standard.name}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{listed.map((project) => {
						const standing = standingLine(
							projectStanding(standards, adoption, project.repos, day)
						)
						return (
							<Fragment key={project.key}>
								{titled && (
									<tr>
										<th
											colSpan={standards.length + 1}
											scope="colgroup"
											aria-label={`${project.name}: ${standing}`}
											className="pt-2 text-start text-xs font-normal"
											data-testid="standards-grid-project"
											data-key={project.key}
										>
											<span className="sticky left-1">
												<span className="font-semibold">{project.name}</span>
												<span className="text-muted-foreground">
													{' · '}
													{standing}
												</span>
											</span>
										</th>
									</tr>
								)}
								{project.repos.map((repo) => (
									<tr
										key={repo}
										data-testid="standards-grid-row"
										data-repo={repo}
									>
										<th
											scope="row"
											title={repo}
											className="bg-background sticky left-0 z-10 max-w-32 truncate pe-1 text-start text-xs font-normal"
										>
											{repo}
										</th>
										{standards.map((standard) => (
											<td key={standard.id}>
												<AdoptionCell
													standard={standard}
													repo={repo}
													row={adoptionOf(adoption, standard.id, repo)}
													today={day}
												/>
											</td>
										))}
									</tr>
								))}
							</Fragment>
						)
					})}
				</tbody>
			</table>
		</div>
	)
}

function AdoptionCell({
	standard,
	repo,
	row,
	today: day,
}: {
	standard: StandardType
	repo: string
	row: AdoptionType | null
	today: string
}) {
	const [open, setOpen] = useState(false)
	const state = row?.state ?? 'not-yet'
	const overdue = reviewOverdue(row, day)
	return (
		<>
			<button
				type="button"
				onClick={() => setOpen(true)}
				title={row?.note || undefined}
				aria-label={`${standard.name} on ${repo}: ${adoptionLabels[state]}${overdue ? ', review overdue' : ''}. Change it`}
				className={cn(
					'flex w-full items-center gap-1 rounded border px-2 py-1 text-xs whitespace-nowrap hover:brightness-95',
					stateClasses[state],
					overdue && 'border-danger-500 border-2'
				)}
				data-testid="adoption-cell"
				data-standard={standard.id}
				data-repo={repo}
				data-state={state}
				data-overdue={overdue || undefined}
			>
				{adoptionLabels[state]}
				{overdue && <CalendarClock className="text-danger-700 size-3" />}
			</button>
			{open && (
				<AdoptionDialog
					standard={standard}
					repo={repo}
					row={row}
					onClose={() => setOpen(false)}
				/>
			)}
		</>
	)
}

const noteLabels: Record<AdoptionStateType, string> = {
	meets: 'Note (optional)',
	delegated: 'Delegated to',
	differs: 'Why it differs',
	'not-yet': 'What is left, or the issue that tracks it (optional)',
}

function AdoptionDialog({
	standard,
	repo,
	row,
	onClose,
}: {
	standard: StandardType
	repo: string
	row: AdoptionType | null
	onClose: () => void
}) {
	const save = useSetAdoption(standard.id)
	const [state, setState] = useState<AdoptionStateType>(row?.state ?? 'not-yet')
	const [note, setNote] = useState(row?.note ?? '')
	const [reviewAt, setReviewAt] = useState(row?.reviewAt ?? '')
	const submit = (event: FormEvent) => {
		event.preventDefault()
		if ((state === 'delegated' || state === 'differs') && !note.trim()) {
			toastError(
				state === 'delegated'
					? 'Say what it is delegated to.'
					: 'Say why it differs.'
			)
			return
		}
		save.mutate(
			{
				repo,
				state,
				note: note.trim(),
				reviewAt: state === 'differs' ? reviewAt || null : null,
			},
			{ onSuccess: onClose, onError: (error) => toastError(error.message) }
		)
	}
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-w-md" data-testid="adoption-dialog">
				<DialogHeader>
					<DialogTitle>
						{standard.name} on {repo}
					</DialogTitle>
					<DialogDescription>{standard.rule}</DialogDescription>
				</DialogHeader>
				<form onSubmit={submit} className="space-y-4">
					<fieldset className="flex flex-wrap gap-1">
						<legend className="sr-only">Where {repo} stands</legend>
						{states.map((option) => (
							<Button
								key={option}
								type="button"
								size="sm"
								variant={state === option ? 'default' : 'neutral'}
								aria-pressed={state === option}
								onClick={() => setState(option)}
								data-testid="adoption-state"
								data-key={option}
							>
								{adoptionLabels[option]}
							</Button>
						))}
					</fieldset>
					<div className="space-y-1">
						<Label htmlFor="adoption-note">{noteLabels[state]}</Label>
						<Input
							id="adoption-note"
							value={note}
							onChange={(event) => setNote(event.target.value)}
							maxLength={ADOPTION_NOTE_MAX}
							required={state === 'delegated' || state === 'differs'}
							placeholder={
								state === 'delegated' ? 'The org-wide workflow in .github' : ''
							}
							data-testid="adoption-note"
						/>
					</div>
					{state === 'differs' && (
						<div className="space-y-1">
							<Label htmlFor="adoption-review">Review on</Label>
							<Input
								id="adoption-review"
								type="date"
								value={reviewAt}
								onChange={(event) => setReviewAt(event.target.value)}
								required
								data-testid="adoption-review"
							/>
							<p className="text-muted-foreground text-xs">
								Your sign-off: only you can record that a repository differs.
								The crew reads why, and the day you will look again.
							</p>
						</div>
					)}
					{row && (
						<p
							className="text-muted-foreground text-xs"
							data-testid="adoption-by"
						>
							Set by {row.byName}, {dayLabel(row.at)}
						</p>
					)}
					<div className="flex justify-end gap-2">
						<Button type="button" variant="ghost" onClick={onClose}>
							Cancel
						</Button>
						<Button
							type="submit"
							disabled={save.isPending}
							data-testid="adoption-save"
						>
							Save
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	)
}

function StandardCard({
	standard,
	adoption,
	projects,
}: {
	standard: StandardType
	adoption: Array<AdoptionType>
	projects: Array<ProjectType>
}) {
	const [editing, setEditing] = useState(false)
	const edit = useEditStandard(standard.id)
	const sweep = useSweep(standard.id)
	const repos = projects.flatMap((project) => project.repos)
	const open = repos.filter((repo) =>
		isOpen(adoptionOf(adoption, standard.id, repo))
	)
	const toSweep = repos.filter((repo) =>
		untouched(adoptionOf(adoption, standard.id, repo))
	)
	const retired = standard.status === 'retired'
	const setStatus = (status: 'in-force' | 'retired') =>
		edit.mutate(
			{
				name: standard.name,
				rule: standard.rule,
				minimal: standard.minimal,
				fuller: standard.fuller,
				detect: standard.detect,
				status,
			},
			{ onError: (error) => toastError(error.message) }
		)
	if (editing) {
		return (
			<div className="bg-card rounded border p-3">
				<StandardForm standard={standard} onDone={() => setEditing(false)} />
			</div>
		)
	}
	return (
		<div
			className={cn(
				'bg-card space-y-2 rounded border p-3 text-sm',
				retired && 'bg-muted/50'
			)}
			data-testid="standard-card"
			data-id={standard.id}
			data-status={standard.status}
		>
			<div className="flex items-baseline gap-2">
				<span className="font-semibold">{standard.name}</span>
				{retired && (
					<span className="text-muted-foreground rounded-full border px-2 text-xs">
						Retired
					</span>
				)}
				<Button
					variant="ghost"
					size="sm"
					className="-my-1 ms-auto"
					onClick={() => setEditing(true)}
					data-testid="standard-edit"
				>
					Edit
				</Button>
			</div>
			<p className="whitespace-pre-wrap">{standard.rule}</p>
			<p
				className="text-muted-foreground text-xs"
				data-testid="standard-summary"
			>
				{repos.length
					? `${repos.length - open.length} of ${repos.length} repositories settled`
					: 'No repositories yet'}
				{standard.sweep &&
					` · ${displayName(standard.sweep.agent)} asked to sweep it ${dayLabel(standard.sweep.at).toLowerCase()}`}
				{standard.proposedBy &&
					` · proposed by ${displayName(standard.proposedBy)}`}
			</p>
			<details>
				<summary className="text-muted-foreground cursor-pointer text-xs">
					Detection, templates and notes
				</summary>
				<div className="mt-2 space-y-3">
					<Field title="How to detect the old pattern" text={standard.detect} />
					<Field title="Minimal template" text={standard.minimal} />
					<Field title="Fuller template" text={standard.fuller} />
					<Field title="Notes from adopting it" text={standard.notes} />
				</div>
			</details>
			<div className="flex flex-wrap gap-2">
				{!retired &&
					sweepers.map((agent) => (
						<Button
							key={agent}
							size="sm"
							variant="soft"
							disabled={sweep.isPending || !toSweep.length}
							title={
								toSweep.length
									? undefined
									: 'Every repository is settled or started on already'
							}
							onClick={() =>
								sweep.mutate(agent, {
									onError: (error) => toastError(error.message),
								})
							}
							data-testid="standard-sweep"
							data-key={agent}
						>
							Ask {displayName(agent)} to sweep it
						</Button>
					))}
				<Button
					size="sm"
					variant="ghost"
					disabled={edit.isPending}
					onClick={() => setStatus(retired ? 'in-force' : 'retired')}
					data-testid="standard-retire"
				>
					{retired ? 'Put back in force' : 'Retire'}
				</Button>
			</div>
		</div>
	)
}

function Field({ title, text }: { title: string; text: string }) {
	return (
		<div className="space-y-1">
			<h4 className="text-xs font-semibold">{title}</h4>
			{text ? (
				<pre className="bg-muted/50 rounded p-2 font-mono text-xs whitespace-pre-wrap">
					{text}
				</pre>
			) : (
				<p className="text-muted-foreground text-xs">None written.</p>
			)}
		</div>
	)
}

function StandardForm({
	standard,
	onDone,
}: {
	standard?: StandardType
	onDone: () => void
}) {
	const add = useAddStandard()
	const edit = useEditStandard(standard?.id ?? 0)
	const [fields, setFields] = useState({
		name: standard?.name ?? '',
		rule: standard?.rule ?? '',
		detect: standard?.detect ?? '',
		minimal: standard?.minimal ?? '',
		fuller: standard?.fuller ?? '',
		notes: standard?.notes ?? '',
	})
	const [openedNotes] = useState(standard?.notes ?? '')
	const set = (field: keyof typeof fields) => (value: string) =>
		setFields((prev) => ({ ...prev, [field]: value }))
	const pending = add.isPending || edit.isPending
	const submit = (event: FormEvent) => {
		event.preventDefault()
		const done = {
			onSuccess: onDone,
			onError: (error: Error) => toastError(error.message),
		}
		if (standard) {
			const { notes, ...rest } = fields
			edit.mutate(
				{
					...rest,
					// Unchanged notes stay out, so notes an agent wrote while this
					// form was open survive the save.
					...(notes === openedNotes ? {} : { notes }),
					status: standard.status === 'retired' ? 'retired' : 'in-force',
				},
				done
			)
		} else {
			const { notes: _, ...input } = fields
			add.mutate(input, done)
		}
	}
	const id = (field: string) => `standard-${standard?.id ?? 'new'}-${field}`
	return (
		<form onSubmit={submit} className="space-y-3" data-testid="standard-form">
			<div className="space-y-1">
				<Label htmlFor={id('name')}>Name</Label>
				<Input
					id={id('name')}
					value={fields.name}
					onChange={(event) => set('name')(event.target.value)}
					maxLength={STANDARD_NAME_MAX}
					required
					placeholder="ship-pr"
					data-testid="standard-name"
				/>
			</div>
			<TextField
				id={id('rule')}
				label="The rule"
				value={fields.rule}
				onChange={set('rule')}
				max={STANDARD_RULE_MAX}
				rows={2}
				required
				placeholder="Every repository has a /ship-pr skill that runs the checks and opens the pull request."
				testId="standard-rule"
			/>
			<TextField
				id={id('detect')}
				label="How to detect the old pattern"
				value={fields.detect}
				onChange={set('detect')}
				max={STANDARD_DETECT_MAX}
				rows={2}
				placeholder="A path, a grep, or a thing to look for"
				testId="standard-detect"
			/>
			<TextField
				id={id('minimal')}
				label="Minimal template (Markdown)"
				value={fields.minimal}
				onChange={set('minimal')}
				max={STANDARD_TEMPLATE_MAX}
				rows={4}
				mono
				testId="standard-minimal"
			/>
			<TextField
				id={id('fuller')}
				label="Fuller template (Markdown)"
				value={fields.fuller}
				onChange={set('fuller')}
				max={STANDARD_TEMPLATE_MAX}
				rows={4}
				mono
				testId="standard-fuller"
			/>
			{standard && (
				<TextField
					id={id('notes')}
					label="Notes from adopting it"
					value={fields.notes}
					onChange={set('notes')}
					max={STANDARD_NOTES_MAX}
					rows={3}
					testId="standard-notes"
				/>
			)}
			<div className="flex justify-end gap-2">
				<Button type="button" variant="ghost" onClick={onDone}>
					Cancel
				</Button>
				<Button type="submit" disabled={pending} data-testid="standard-save">
					Save
				</Button>
			</div>
		</form>
	)
}

function TextField({
	id,
	label,
	value,
	onChange,
	max,
	rows,
	required = false,
	mono = false,
	placeholder,
	testId,
}: {
	id: string
	label: string
	value: string
	onChange: (value: string) => void
	max: number
	rows: number
	required?: boolean
	mono?: boolean
	placeholder?: string
	testId: string
}) {
	return (
		<div className="space-y-1">
			<Label htmlFor={id}>{label}</Label>
			<Textarea
				id={id}
				value={value}
				onChange={(event) => onChange(event.target.value)}
				maxLength={max}
				rows={rows}
				required={required}
				placeholder={placeholder}
				className={cn(mono && 'font-mono text-xs')}
				data-testid={testId}
			/>
		</div>
	)
}
