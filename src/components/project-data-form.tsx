import { type FormEvent, useState } from 'react'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select'
import { toastError, toastSuccess } from '@/components/ui/sonner'
import {
	dataReadersQuery,
	useRemoveProjectData,
	useSetProjectData,
} from '@/lib/project-data'
import {
	DATA_NOTES_MAX,
	ProjectDataInputSchema,
	type DataReadersType,
} from '../../shared/project-data'
import type { ProjectType } from '../../shared/crew'

const NONE = ''

// A project's database reader: which Hyperdrive binding reaches its
// database, whether the activity queries fit it, and the admin's notes on
// it. The bindings offered are the ones the Worker has; adding one is a
// change to wrangler.jsonc.
export function ProjectDataForm({ project }: { project: ProjectType }) {
	const { data } = useSuspenseQuery(dataReadersQuery())
	const reader = data.readers.find((item) => item.project === project.key)
	return (
		<ReaderForm
			key={reader?.updatedAt ?? 'none'}
			project={project}
			data={data}
		/>
	)
}

// Its fields start from the reader as saved, and start again when the room
// sends a newer one.
function ReaderForm({
	project,
	data,
}: {
	project: ProjectType
	data: DataReadersType
}) {
	const reader = data.readers.find((item) => item.project === project.key)
	const save = useSetProjectData(project.key)
	const remove = useRemoveProjectData(project.key)
	const [binding, setBinding] = useState(reader?.connection.binding ?? NONE)
	const [activityQueries, setActivityQueries] = useState(
		reader?.activityQueries ?? false
	)
	const [notes, setNotes] = useState(reader?.notes ?? '')
	const id = (field: string) => `project-${project.key}-data-${field}`
	const takenBy = (name: string) =>
		data.readers.find(
			(item) => item.connection.binding === name && item.project !== project.key
		)?.project
	const items = [
		{ value: NONE, label: 'None' },
		...data.bindings.map((name) => ({
			value: name,
			label: takenBy(name) ? `${name} (${takenBy(name)}'s)` : name,
		})),
		...(reader && !reader.connected
			? [
					{
						value: reader.connection.binding,
						label: `${reader.connection.binding} (missing from the Worker)`,
					},
				]
			: []),
	]

	const submit = (event: FormEvent) => {
		event.preventDefault()
		if (binding === NONE) {
			if (!reader) return
			remove.mutate(undefined, {
				onSuccess: () => toastSuccess(`${project.name} has no reader now`),
				onError: (error) => toastError(error.message),
			})
			return
		}
		const parsed = ProjectDataInputSchema.safeParse({
			connection: { kind: 'hyperdrive', binding },
			activityQueries,
			notes,
		})
		if (!parsed.success) {
			toastError(parsed.error.issues[0].message)
			return
		}
		save.mutate(parsed.data, {
			onSuccess: () => toastSuccess('Saved'),
			onError: (error) => toastError(error.message),
		})
	}

	return (
		<form
			onSubmit={submit}
			className="bg-card space-y-3 rounded-2xl border p-4"
			data-testid="project-data-form"
			data-key={project.key}
		>
			<div>
				<h3 className="font-semibold">{project.name}'s database reader</h3>
				<p className="text-muted-foreground text-sm">
					A Hyperdrive binding to a read-only role in the app's database. Make
					sure the role has only the permissions you are comfortable with: every
					agent with database tools can query what it reads.
					{reader && !reader.connected
						? ` This Worker has no binding named ${reader.connection.binding}, so nothing reads it now.`
						: ''}
				</p>
			</div>
			<div className="space-y-1">
				<Label htmlFor={id('binding')}>Binding</Label>
				<Select
					items={items}
					value={binding}
					onValueChange={(value) => setBinding(value ?? NONE)}
				>
					<SelectTrigger
						id={id('binding')}
						className="bg-card w-full border sm:w-80"
						data-testid="project-data-binding"
					>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{items.map((item) => (
							<SelectItem
								key={item.value}
								value={item.value}
								data-testid="project-data-binding-option"
								data-key={item.value}
							>
								{item.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				{data.bindings.length === 0 && (
					<p className="text-muted-foreground text-xs">
						The Worker has no Hyperdrive binding yet. Add one to wrangler.jsonc,
						at the top level and under previews.
					</p>
				)}
			</div>
			{binding !== NONE && (
				<>
					<div className="flex items-start gap-2 text-sm">
						<input
							id={id('activity')}
							aria-label="The activity queries fit this database"
							type="checkbox"
							className="mt-1"
							checked={activityQueries}
							onChange={(event) => setActivityQueries(event.target.checked)}
							data-testid="project-data-activity"
						/>
						<Label htmlFor={id('activity')} className="font-normal">
							The activity queries fit this database: the Activity page, the
							charts in the project's room and activity_between.
						</Label>
					</div>
					<div className="space-y-1">
						<Label htmlFor={id('notes')}>What the crew should know</Label>
						<Textarea
							id={id('notes')}
							value={notes}
							onChange={(event) => setNotes(event.target.value)}
							placeholder="What the catalog cannot say: what a null column means, which table holds what."
							maxLength={DATA_NOTES_MAX}
							rows={4}
							data-testid="project-data-notes"
						/>
					</div>
				</>
			)}
			<div className="flex justify-end">
				<Button
					type="submit"
					disabled={
						save.isPending || remove.isPending || (!reader && binding === NONE)
					}
					data-testid="project-data-save"
				>
					{binding === NONE && reader ? 'Disconnect' : 'Save'}
				</Button>
			</div>
		</form>
	)
}
