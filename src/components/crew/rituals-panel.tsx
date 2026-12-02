import { useState } from 'react'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { toastError, toastSuccess } from '@/components/ui/sonner'
import { cn } from '@/lib/utils'
import { dayLabel } from '@/lib/format'
import { projectsQuery } from '@/lib/projects'
import {
	ritualsQuery,
	useRestoreRitualPrompt,
	useSetRitual,
} from '@/lib/rituals'
import { displayName, type CrewKey } from '../../../shared/crew'
import {
	RITUAL_PROMPT_MAX,
	ritualTriggerLabels,
	type RitualType,
} from '../../../shared/rituals'
import { Empty, Section } from './workspace-parts'

const fail = (error: Error) => toastError(error.message)
const EVERY_PROJECT = 'every'

// An agent's room's details: the rituals it runs.
export function AgentRituals({ agent }: { agent: CrewKey }) {
	const { data: rituals } = useSuspenseQuery(ritualsQuery())
	const mine = rituals.filter((ritual) => ritual.agent === agent)
	return (
		<Section title="Rituals">
			<RitualList rituals={mine} />
		</Section>
	)
}

export function RitualList({ rituals }: { rituals: Array<RitualType> }) {
	if (!rituals.length) return <Empty>No rituals.</Empty>
	return (
		<ul className="space-y-3" data-testid="rituals">
			{rituals.map((ritual) => (
				<li key={ritual.key}>
					<RitualCard ritual={ritual} />
				</li>
			))}
		</ul>
	)
}

// A ritual: a prompt its agent runs when its trigger fires. The admin turns
// it on or off, picks the projects it runs for, and edits the prompt or
// restores the one in code.
function RitualCard({ ritual }: { ritual: RitualType }) {
	const { data: projects } = useSuspenseQuery(projectsQuery())
	const save = useSetRitual(ritual.key)
	const restore = useRestoreRitualPrompt(ritual.key)
	const [open, setOpen] = useState(false)
	const [draft, setDraft] = useState<string | null>(null)
	const busy = save.isPending || restore.isPending
	const agent = displayName(ritual.agent)
	const projectItems = [
		{ value: EVERY_PROJECT, label: 'Every project' },
		...projects.map((project) => ({ value: project.key, label: project.name })),
	]

	return (
		<section
			className={cn(
				'bg-card space-y-2 rounded border p-3 text-sm',
				!ritual.enabled && 'bg-muted/50'
			)}
			data-testid="ritual"
			data-key={ritual.key}
			data-enabled={ritual.enabled}
		>
			<div className="flex flex-wrap items-baseline gap-2">
				<span className="font-semibold">{ritual.name}</span>
				<span className="text-muted-foreground text-xs">
					{agent} · {ritualTriggerLabels[ritual.trigger]}
				</span>
			</div>
			<div className="flex flex-wrap items-center gap-2">
				<fieldset className="flex gap-1">
					<legend className="sr-only">{ritual.name} is</legend>
					{([true, false] as const).map((on) => (
						<Button
							key={String(on)}
							type="button"
							size="sm"
							variant={ritual.enabled === on ? 'default' : 'ghost'}
							aria-pressed={ritual.enabled === on}
							disabled={busy}
							onClick={() =>
								ritual.enabled !== on &&
								save.mutate({ enabled: on }, { onError: fail })
							}
							data-testid="ritual-enabled"
							data-key={on ? 'on' : 'off'}
						>
							{on ? 'On' : 'Off'}
						</Button>
					))}
				</fieldset>
				<Select
					value={ritual.project ?? EVERY_PROJECT}
					onValueChange={(value) =>
						save.mutate(
							{ project: value === EVERY_PROJECT ? null : (value as string) },
							{ onError: fail }
						)
					}
					items={projectItems}
				>
					<SelectTrigger
						className="h-8 w-44 border"
						aria-label={`Projects ${ritual.name} runs for`}
						data-testid="ritual-project"
					>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{projectItems.map((item) => (
							<SelectItem key={item.value} value={item.value}>
								{item.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>
			<Button
				variant="ghost"
				size="sm"
				className="-ms-2"
				aria-expanded={open}
				onClick={() => setOpen((value) => !value)}
				data-testid="ritual-prompt-toggle"
			>
				The prompt
				<span className="text-muted-foreground font-normal">
					{ritual.editedAt
						? `· your version, ${dayLabel(ritual.editedAt)}`
						: '· the recommended one'}
				</span>
			</Button>
			{open && draft === null && (
				<div className="space-y-2">
					<p
						className="bg-background max-h-80 overflow-y-auto rounded border p-3 whitespace-pre-wrap"
						data-testid="ritual-prompt"
					>
						{ritual.prompt}
					</p>
					<div className="flex flex-wrap items-center gap-2">
						<Button
							size="sm"
							variant="soft"
							onClick={() => setDraft(ritual.prompt)}
							data-testid="ritual-prompt-edit"
						>
							Edit
						</Button>
						{ritual.editedAt && ritual.original && (
							<Button
								size="sm"
								variant="ghost"
								disabled={busy}
								onClick={() =>
									restore.mutate(undefined, {
										onSuccess: () =>
											toastSuccess('The recommended prompt is back'),
										onError: fail,
									})
								}
								data-testid="ritual-prompt-restore"
							>
								Restore the original
							</Button>
						)}
						<span className="text-muted-foreground text-xs">
							{agent} hears about each change you make here on its next run.
						</span>
					</div>
				</div>
			)}
			{open && draft !== null && (
				<form
					className="space-y-2"
					onSubmit={(event) => {
						event.preventDefault()
						const prompt = draft.trim()
						if (!prompt) return
						save.mutate(
							{ prompt },
							{
								onSuccess: () => {
									setDraft(null)
									toastSuccess(`"${ritual.name}" saved`)
								},
								onError: fail,
							}
						)
					}}
				>
					<Textarea
						value={draft}
						onChange={(event) => setDraft(event.target.value)}
						rows={14}
						maxLength={RITUAL_PROMPT_MAX}
						aria-label={`The prompt of ${ritual.name}`}
						className="font-mono text-xs"
						data-testid="ritual-prompt-input"
					/>
					<div className="flex gap-2">
						<Button
							type="submit"
							size="sm"
							disabled={busy || !draft.trim()}
							data-testid="ritual-prompt-save"
						>
							Save
						</Button>
						<Button
							type="button"
							size="sm"
							variant="ghost"
							onClick={() => setDraft(null)}
						>
							Cancel
						</Button>
					</div>
				</form>
			)}
		</section>
	)
}
