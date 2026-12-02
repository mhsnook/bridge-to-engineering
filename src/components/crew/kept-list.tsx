import { useState, type ReactNode } from 'react'
import { Check, X } from 'lucide-react'
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button, buttonVariants } from '@/components/ui/button'
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select'
import { toastError, toastSuccess } from '@/components/ui/sonner'
import { cn } from '@/lib/utils'
import { dayLabel } from '@/lib/format'
import { isCrewKey, type CrewKey, type MemoryType } from '../../../shared/crew'
import { isWorkspaceKind, type KeptRefType } from '../../../shared/kept'
import {
	useCloseOpenItem,
	useDeleteTodo,
	useEditCharter,
	useEditCommonKnowledge,
	useEditMemory,
	useEditOpenItem,
	useEditTodo,
	useForgetCommonKnowledge,
	useForgetMemory,
} from '@/lib/crew'
import { useDeleteKept, useMoveKept } from '@/lib/kept'
import { EditableEntry } from './editable-entry'

// One row of the settings page's list, whatever it is.
export type KeptRow = {
	ref: KeptRefType
	owner: string
	ownerName: string
	// What kind of entry it is, such as "Lesson" or "Writing style".
	label: string
	text: string
	at: string
	memoryKind?: MemoryType['kind']
	// A to-do's.
	done?: boolean
	note?: string | null
}

export const rowKey = (ref: KeptRefType) => `${ref.type}:${ref.id}`

const nouns: Record<KeptRefType['type'], [string, string]> = {
	memory: ['memory', 'memories'],
	todo: ['to-do', 'to-dos'],
	'open-item': ['open item', 'open items'],
	charter: ['charter entry', 'charter entries'],
	knowledge: ['charter entry', 'charter entries'],
}

const countOf = (n: number, rows: Array<KeptRow>) => {
	const [one, many] = nouns[rows[0]?.ref.type ?? 'memory']
	return `${n} ${n === 1 ? one : many}`
}

const pastTense = { Delete: 'Deleted', Close: 'Closed', Drop: 'Dropped' }

export type MoveTarget = { value: string; label: string }

// The rows a filter shows, each with a box to select it, and the bulk
// actions for what is selected.
export function KeptList({
	rows,
	targets,
	empty,
}: {
	rows: Array<KeptRow>
	targets: Array<MoveTarget>
	empty: ReactNode
}) {
	const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
	// Only what the filter shows counts, so a hidden row is never deleted.
	const chosen = rows.filter((row) => selected.has(rowKey(row.ref)))
	const all = rows.length > 0 && chosen.length === rows.length
	const toggle = (key: string) =>
		setSelected((keys) => {
			const next = new Set(keys)
			if (!next.delete(key)) next.add(key)
			return next
		})

	return (
		<div className="space-y-3">
			<label className="text-muted-foreground flex min-h-8 items-center gap-2 text-sm">
				<input
					type="checkbox"
					className="size-4 accent-current"
					checked={all}
					disabled={!rows.length}
					onChange={() =>
						setSelected(
							all ? new Set() : new Set(rows.map((row) => rowKey(row.ref)))
						)
					}
					aria-label="Select every row shown"
					data-testid="settings-select-all"
				/>
				{rows.length === 1 ? '1 shown' : `${rows.length} shown`}
				{chosen.length > 0 && ` · ${chosen.length} selected`}
			</label>
			{rows.length ? (
				<ul className="space-y-2" data-testid="settings-list">
					{rows.map((row) => (
						<RowEntry
							key={rowKey(row.ref)}
							row={row}
							leading={
								<input
									type="checkbox"
									className="mt-0.5 size-4 shrink-0 accent-current"
									aria-label={`Select "${row.text.slice(0, 60)}"`}
									checked={selected.has(rowKey(row.ref))}
									onChange={() => toggle(rowKey(row.ref))}
									data-testid="settings-select"
								/>
							}
						/>
					))}
				</ul>
			) : (
				<p className="text-muted-foreground text-sm">{empty}</p>
			)}
			{chosen.length > 0 && (
				<BulkBar
					rows={chosen}
					targets={targets}
					onDone={() => setSelected(new Set())}
				/>
			)}
		</div>
	)
}

function Meta({ row, extra }: { row: KeptRow; extra?: ReactNode }) {
	return (
		<span className="text-muted-foreground ms-2 text-xs">
			{row.ownerName} · {row.label} · {dayLabel(row.at)}
			{extra}
		</span>
	)
}

const entryClass = 'bg-card rounded border p-3'

function RowEntry({ row, leading }: { row: KeptRow; leading: ReactNode }) {
	if (row.ref.type === 'memory' && isCrewKey(row.owner)) {
		return <MemoryEntry row={row} agent={row.owner} leading={leading} />
	}
	if (row.ref.type === 'todo' && isCrewKey(row.owner)) {
		return <TodoEntry row={row} agent={row.owner} leading={leading} />
	}
	if (row.ref.type === 'open-item' && isCrewKey(row.owner)) {
		return <OpenItemEntry row={row} agent={row.owner} leading={leading} />
	}
	if (row.ref.type === 'knowledge') {
		return <KnowledgeEntry row={row} leading={leading} />
	}
	return <CharterEntry row={row} leading={leading} />
}

type EntryProps = { row: KeptRow; leading: ReactNode }

function MemoryEntry({ row, agent, leading }: EntryProps & { agent: CrewKey }) {
	const edit = useEditMemory(agent)
	const forget = useForgetMemory(agent)
	return (
		<EditableEntry
			id={row.ref.id}
			text={row.text}
			label="Memory"
			leading={leading}
			busy={edit.isPending || forget.isPending}
			onSave={(text) => edit.mutateAsync({ id: row.ref.id, text })}
			onDelete={() => forget.mutateAsync(row.ref.id)}
			deleteLabel="Delete this memory"
			quiet
			className={entryClass}
			testId="settings-entry"
		>
			{row.text}
			<Meta row={row} />
		</EditableEntry>
	)
}

function TodoEntry({ row, agent, leading }: EntryProps & { agent: CrewKey }) {
	const edit = useEditTodo(agent)
	const remove = useDeleteTodo(agent)
	return (
		<EditableEntry
			id={row.ref.id}
			text={row.text}
			label="To-do"
			leading={leading}
			busy={edit.isPending || remove.isPending}
			onSave={(text) => edit.mutateAsync({ id: row.ref.id, text })}
			onDelete={() => remove.mutateAsync(row.ref.id)}
			deleteLabel="Delete this to-do"
			quiet
			className={entryClass}
			testId="settings-entry"
		>
			<span className={cn(row.done && 'text-muted-foreground line-through')}>
				{row.text}
			</span>
			<Meta
				row={row}
				extra={
					<>
						{row.note && ` · ${row.note}`}
						<button
							type="button"
							className="hover:text-foreground ms-2 inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
							disabled={edit.isPending}
							onClick={() =>
								edit.mutate(
									{ id: row.ref.id, done: !row.done },
									{ onError: (error) => toastError(error.message) }
								)
							}
							data-testid="settings-todo-done"
						>
							{row.done ? (
								<>
									<X className="size-3" /> Not done
								</>
							) : (
								<>
									<Check className="size-3" /> Done
								</>
							)}
						</button>
					</>
				}
			/>
		</EditableEntry>
	)
}

function OpenItemEntry({
	row,
	agent,
	leading,
}: EntryProps & { agent: CrewKey }) {
	const edit = useEditOpenItem(agent)
	const close = useCloseOpenItem(agent)
	return (
		<EditableEntry
			id={row.ref.id}
			text={row.text}
			label="Open item"
			leading={leading}
			busy={edit.isPending || close.isPending}
			onSave={(title) => edit.mutateAsync({ id: row.ref.id, title })}
			onDelete={() => close.mutateAsync(row.ref.id)}
			deleteLabel="Close this item"
			deleteIcon={<Check />}
			quiet
			className={entryClass}
			testId="settings-entry"
		>
			{row.text}
			<Meta row={row} />
		</EditableEntry>
	)
}

function CharterEntry({ row, leading }: EntryProps) {
	const edit = useEditCharter()
	return (
		<EditableEntry
			id={row.ref.id}
			text={row.text}
			label={row.label === 'Rule' ? 'Project rule' : 'Charter entry'}
			leading={leading}
			busy={edit.isPending}
			onSave={(text) => edit.mutateAsync({ id: row.ref.id, text })}
			onDelete={() => edit.mutateAsync({ id: row.ref.id, status: 'dropped' })}
			deleteLabel="Drop this entry"
			quiet
			className={entryClass}
			testId="settings-entry"
		>
			{row.text}
			<Meta row={row} />
		</EditableEntry>
	)
}

function KnowledgeEntry({ row, leading }: EntryProps) {
	const edit = useEditCommonKnowledge()
	const forget = useForgetCommonKnowledge()
	return (
		<EditableEntry
			id={row.ref.id}
			text={row.text}
			label="Charter entry"
			leading={leading}
			busy={edit.isPending || forget.isPending}
			onSave={(text) => edit.mutateAsync({ id: row.ref.id, text })}
			onDelete={() => forget.mutateAsync(row.ref.id)}
			deleteLabel="Delete this entry"
			quiet
			className={entryClass}
			testId="settings-entry"
		>
			{row.text}
			<Meta row={row} />
		</EditableEntry>
	)
}

// Stays at the foot of the page while rows are selected, so it is in
// reach on a phone however far down the list the admin is.
function BulkBar({
	rows,
	targets,
	onDone,
}: {
	rows: Array<KeptRow>
	targets: Array<MoveTarget>
	onDone: () => void
}) {
	const [to, setTo] = useState<string | null>(null)
	const [kind, setKind] = useState<'principle' | 'lesson'>('principle')
	const [confirming, setConfirming] = useState(false)
	const remove = useDeleteKept()
	const move = useMoveKept()
	const busy = remove.isPending || move.isPending
	const items = rows.map((row) => row.ref)
	const workspace = rows.every((row) => isWorkspaceKind(row.ref.type))
	// An agent's charter keeps principles and lessons; a rule or a crew
	// entry moving there needs one of the two.
	const needsKind =
		!workspace &&
		!!to &&
		isCrewKey(to) &&
		rows.some((row) => row.label === 'Rule' || row.ref.type === 'knowledge')
	const what = countOf(rows.length, rows)
	const deleteVerb = rows.every((row) => row.ref.type === 'open-item')
		? 'Close'
		: rows.some((row) => row.ref.type === 'charter')
			? 'Drop'
			: 'Delete'

	return (
		<div
			className="bg-background sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-t px-4 py-3 shadow-[0_-4px_12px_-8px_rgb(0_0_0/0.2)]"
			data-testid="settings-bulk-bar"
		>
			<span className="text-sm font-semibold">{what} selected</span>
			<div className="flex basis-full flex-wrap items-center gap-2 sm:basis-auto">
				<Select
					value={to}
					onValueChange={(value) => setTo(value as string | null)}
					items={targets}
				>
					<SelectTrigger
						className="h-8 w-52 border"
						aria-label="Move to"
						data-testid="settings-move-to"
					>
						<SelectValue placeholder="Move to…" />
					</SelectTrigger>
					<SelectContent>
						{targets.map((target) => (
							<SelectItem
								key={target.value}
								value={target.value}
								data-testid="settings-move-target"
								data-key={target.value}
							>
								{target.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				{needsKind && (
					<Select
						value={kind}
						onValueChange={(value) => setKind(value as 'principle' | 'lesson')}
						items={[
							{ value: 'principle', label: 'as principles' },
							{ value: 'lesson', label: 'as lessons' },
						]}
					>
						<SelectTrigger
							className="h-8 w-36 border"
							aria-label="What they become"
							data-testid="settings-move-kind"
						>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="principle">as principles</SelectItem>
							<SelectItem value="lesson">as lessons</SelectItem>
						</SelectContent>
					</Select>
				)}
				<Button
					size="sm"
					variant="soft"
					disabled={busy || !to}
					onClick={() =>
						to &&
						move.mutate(
							{
								items,
								to: to as never,
								...(needsKind ? { kind } : {}),
							},
							{
								onSuccess: ({ count }) => {
									toastSuccess(
										count
											? `Moved ${countOf(count, rows)}`
											: 'Nothing to move: they are there already'
									)
									setTo(null)
									onDone()
								},
								onError: (error) => toastError(error.message),
							}
						)
					}
					data-testid="settings-move"
				>
					Move
				</Button>
				<Button
					size="sm"
					variant="ghost"
					disabled={busy}
					onClick={() => setConfirming(true)}
					data-testid="settings-delete"
				>
					{deleteVerb}
				</Button>
				<Button size="sm" variant="ghost" disabled={busy} onClick={onDone}>
					Clear
				</Button>
			</div>
			<AlertDialog open={confirming} onOpenChange={setConfirming}>
				<AlertDialogContent data-testid="settings-delete-dialog">
					<AlertDialogHeader>
						<AlertDialogTitle>
							{deleteVerb} {what}?
						</AlertDialogTitle>
						<AlertDialogDescription>
							{workspace
								? 'Each agent hears what you changed at its next run, in one line.'
								: 'Every agent reads the charters at the start of every run, so the next run goes without them.'}{' '}
							This cannot be undone here.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							className={buttonVariants({ variant: 'red' })}
							onClick={() => {
								setConfirming(false)
								remove.mutate(items, {
									onSuccess: ({ count }) => {
										toastSuccess(
											`${pastTense[deleteVerb]} ${countOf(count, rows)}`
										)
										onDone()
									},
									onError: (error) => toastError(error.message),
								})
							}}
							data-testid="settings-delete-confirm"
						>
							{deleteVerb}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	)
}
