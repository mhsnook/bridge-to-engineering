import { type FormEvent, useState } from 'react'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { toastError } from '@/components/ui/sonner'
import { cn } from '@/lib/utils'
import { dayLabel } from '@/lib/format'
import { focusQuery, useSetFocus } from '@/lib/focus'
import { projectsQuery } from '@/lib/projects'
import { type ProjectType } from '../../../shared/crew'
import {
	FOCUS_MILESTONE_MAX,
	FOCUS_STANCE_MAX,
	type FocusStateType,
	type FocusType,
	unsetFocus,
} from '../../../shared/focus'
import { Empty, Section } from './workspace-parts'

const intro =
	'Which projects you are working on now, and how the crew should treat each. Every agent reads this at the start of every run and takes a stance as your standing instruction for its project.'

// The Ready Room's details: every project's focus.
export function FocusPanel() {
	const { data: projects } = useSuspenseQuery(projectsQuery())
	const { data: focus } = useSuspenseQuery(focusQuery())
	return (
		<Section title="Focus">
			<div className="space-y-3" data-testid="focus-panel">
				<p className="text-muted-foreground text-sm">{intro}</p>
				{projects.length ? (
					<ul className="space-y-3">
						{projects.map((project) => (
							<li key={project.key}>
								<FocusCard
									project={project}
									focus={focusFor(focus, project.key)}
									titled
								/>
							</li>
						))}
					</ul>
				) : (
					<Empty>Add a project on the Projects page to set its focus.</Empty>
				)}
			</div>
		</Section>
	)
}

// A project's room's details: that project's focus.
export function ProjectFocusPanel({ project }: { project: ProjectType }) {
	const { data: focus } = useSuspenseQuery(focusQuery())
	return (
		<Section title={`${project.name}'s focus`}>
			<div className="space-y-3" data-testid="focus-panel">
				<p className="text-muted-foreground text-sm">
					Whether {project.name} is active or parked, and how the crew should
					treat it. Every agent reads this at the start of every run, and a run
					in this room is told it first.
				</p>
				<FocusCard project={project} focus={focusFor(focus, project.key)} />
			</div>
		</Section>
	)
}

// A project added since the query last ran has no entry yet.
const focusFor = (focus: Array<FocusType>, key: string) =>
	focus.find((item) => item.project === key) ?? unsetFocus(key)

function FocusCard({
	project,
	focus,
	titled = false,
}: {
	project: ProjectType
	focus: FocusType
	titled?: boolean
}) {
	// The focus as it was when the form opened, or false while it is shut.
	const [editing, setEditing] = useState<string | null | false>(false)
	return (
		<div
			className={cn(
				'bg-card space-y-2 rounded border p-3 text-sm',
				focus.state === 'parked' && 'bg-muted/50'
			)}
			data-testid="focus-card"
			data-key={project.key}
			data-state={focus.state}
		>
			{editing !== false ? (
				<FocusForm
					key={focus.updatedAt}
					project={project}
					focus={focus}
					changed={editing !== focus.updatedAt}
					onDone={() => setEditing(false)}
				/>
			) : (
				<>
					<div className="flex items-baseline gap-2">
						{titled && <span className="font-semibold">{project.name}</span>}
						<StateLabel state={focus.state} />
						<Button
							variant="ghost"
							size="sm"
							className="-my-1 ms-auto"
							data-testid="focus-edit"
							onClick={() => setEditing(focus.updatedAt)}
						>
							Edit
						</Button>
					</div>
					{focus.milestone && (
						<p data-testid="focus-milestone-text">
							<span className="text-muted-foreground">Milestone: </span>
							{focus.milestone}
						</p>
					)}
					{focus.stance ? (
						<p className="whitespace-pre-wrap" data-testid="focus-stance-text">
							{focus.stance}
						</p>
					) : (
						<p className="text-muted-foreground">
							{focus.updatedAt ? 'No stance.' : 'Not set: active, no stance.'}
						</p>
					)}
					{focus.updatedAt && (
						<p className="text-muted-foreground text-xs">
							Set {dayLabel(focus.updatedAt)}
						</p>
					)}
				</>
			)}
		</div>
	)
}

function StateLabel({ state }: { state: FocusStateType }) {
	return (
		<span
			className={cn(
				'rounded-full border px-2 text-xs',
				state === 'active'
					? 'border-primary-700 text-primary-800'
					: 'text-muted-foreground'
			)}
		>
			{state === 'active' ? 'Active' : 'Parked'}
		</span>
	)
}

function FocusForm({
	project,
	focus,
	changed,
	onDone,
}: {
	project: ProjectType
	focus: FocusType
	// Saved elsewhere since the form opened, so it shows the newer focus.
	changed: boolean
	onDone: () => void
}) {
	const save = useSetFocus(project.key)
	const [state, setState] = useState(focus.state)
	const [stance, setStance] = useState(focus.stance)
	const [milestone, setMilestone] = useState(focus.milestone ?? '')
	const id = (field: string) => `focus-${project.key}-${field}`
	const submit = (event: FormEvent) => {
		event.preventDefault()
		save.mutate(
			{ state, stance, milestone },
			{ onSuccess: onDone, onError: (error) => toastError(error.message) }
		)
	}
	return (
		<form onSubmit={submit} className="space-y-3" data-testid="focus-form">
			{changed && (
				<p
					className="text-muted-foreground text-sm"
					data-testid="focus-changed"
				>
					This focus was saved somewhere else while you edited it, so the form
					now shows that version.
				</p>
			)}
			<fieldset className="flex gap-1">
				<legend className="sr-only">{project.name} is</legend>
				{(['active', 'parked'] as const).map((option) => (
					<Button
						key={option}
						type="button"
						size="sm"
						variant={state === option ? 'default' : 'neutral'}
						aria-pressed={state === option}
						data-testid="focus-state"
						data-key={option}
						onClick={() => setState(option)}
					>
						{option === 'active' ? 'Active' : 'Parked'}
					</Button>
				))}
			</fieldset>
			<div className="space-y-1">
				<Label htmlFor={id('milestone')}>Active milestone</Label>
				<Input
					id={id('milestone')}
					value={milestone}
					onChange={(event) => setMilestone(event.target.value)}
					maxLength={FOCUS_MILESTONE_MAX}
					placeholder="A milestone's title, and #number if it has one"
					data-testid="focus-milestone"
				/>
			</div>
			<div className="space-y-1">
				<Label htmlFor={id('stance')}>Stance</Label>
				<Textarea
					id={id('stance')}
					value={stance}
					onChange={(event) => setStance(event.target.value)}
					maxLength={FOCUS_STANCE_MAX}
					rows={4}
					placeholder={
						state === 'parked'
							? 'Not today: fix it if it is a security problem, otherwise file an issue that will not go stale and close the thread.'
							: 'What the crew should push on, and what can wait.'
					}
					data-testid="focus-stance"
				/>
				<p className="text-muted-foreground text-end text-xs">
					{stance.trim().length} / {FOCUS_STANCE_MAX}
				</p>
			</div>
			<div className="flex justify-end gap-2">
				<Button
					type="button"
					variant="ghost"
					onClick={onDone}
					data-testid="focus-cancel"
				>
					Cancel
				</Button>
				<Button
					type="submit"
					disabled={save.isPending}
					data-testid="focus-save"
				>
					Save
				</Button>
			</div>
		</form>
	)
}
