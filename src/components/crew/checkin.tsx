import { useState } from 'react'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { Sunrise } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toastError, toastSuccess } from '@/components/ui/sonner'
import {
	COACH,
	COACH_RITUAL,
	localDate,
	parsePattern,
	patternText,
	positionText,
	sprintPosition,
	type SprintCalendarType,
} from '../../../shared/checkin'
import { displayName } from '../../../shared/crew'
import { checkinSettingsQuery, useSetCheckinSettings } from '@/lib/checkin'
import { roomQuery, useStartThread } from '@/lib/crew'
import { ritualsQuery } from '@/lib/rituals'
import { useOpenThread } from './dm-thread'

// Starts the morning check-in, a thread in the first officer's room, or
// opens today's again. Hidden while the admin has the ritual turned off.
export function CheckinButton() {
	const { data: rituals } = useQuery(ritualsQuery())
	const start = useStartThread()
	const open = useOpenThread()
	const coach = rituals?.find((ritual) => ritual.key === COACH_RITUAL)
	if (!coach?.enabled) return null
	return (
		<Button
			size="sm"
			variant="soft"
			disabled={start.isPending}
			data-testid="room-start-checkin"
			onClick={() =>
				void start
					.mutateAsync({
						room: COACH,
						start: { from: 'checkin' },
						body: '',
						images: [],
					})
					.then(
						(thread) => open(COACH, thread.root.id),
						(error: Error) => toastError(error.message)
					)
			}
		>
			<Sunrise /> Morning check-in
		</Button>
	)
}

// Where today falls in the calendar, in the admin's time zone.
function Position({ calendar }: { calendar: SprintCalendarType }) {
	const { data: room } = useQuery(roomQuery())
	const today = localDate(new Date(), room?.weekly.timezone ?? 'UTC')
	return (
		<p className="text-muted-foreground text-sm" data-testid="checkin-position">
			{positionText(sprintPosition(calendar, today))}
		</p>
	)
}

// The admin's settings for the check-in, in the first officer's details.
export function CheckinSettings() {
	const { data: settings } = useSuspenseQuery(checkinSettingsQuery())
	const save = useSetCheckinSettings()
	const [anchor, setAnchor] = useState(settings.calendar?.anchor ?? '')
	const [pattern, setPattern] = useState(
		settings.calendar ? patternText(settings.calendar.blocks) : ''
	)
	const [cap, setCap] = useState(settings.cap?.toString() ?? '')
	const parsed = pattern.trim() ? parsePattern(pattern) : null
	const calendarError =
		parsed && !parsed.ok
			? parsed.error
			: !!anchor !== !!pattern.trim()
				? 'Give both the first day and the pattern, or neither'
				: null
	const calendar: SprintCalendarType | null =
		anchor && parsed?.ok ? { anchor, blocks: parsed.blocks } : null
	return (
		<form
			className="space-y-3 pt-2 text-sm"
			data-testid="checkin-settings"
			onSubmit={(event) => {
				event.preventDefault()
				if (calendarError) return
				save.mutate(
					{ calendar, cap: cap ? Number(cap) : null },
					{
						onSuccess: () => toastSuccess('Check-in settings saved'),
						onError: (error) => toastError(error.message),
					}
				)
			}}
		>
			<p className="text-muted-foreground">
				{displayName(COACH)} holds the morning check-in in a thread here. Its
				prompt is the “Morning check-in” ritual, below.
			</p>
			<fieldset className="space-y-2">
				<legend className="font-medium">Sprint calendar</legend>
				<div className="flex flex-wrap items-center gap-2">
					<label
						htmlFor="checkin-anchor"
						className="text-muted-foreground w-40"
					>
						First day of a cycle
					</label>
					<Input
						type="date"
						value={anchor}
						onChange={(event) => setAnchor(event.target.value)}
						className="w-44"
						id="checkin-anchor"
						data-testid="checkin-anchor"
					/>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<label
						htmlFor="checkin-pattern"
						className="text-muted-foreground w-40"
					>
						Weeks, repeating
					</label>
					<Input
						value={pattern}
						onChange={(event) => setPattern(event.target.value)}
						placeholder="break 2, work 3, break 1, work 3"
						className="min-w-0 flex-1"
						id="checkin-pattern"
						data-testid="checkin-pattern"
					/>
				</div>
				{calendarError ? (
					<p className="text-destructive" data-testid="checkin-calendar-error">
						{calendarError}
					</p>
				) : calendar ? (
					<Position calendar={calendar} />
				) : (
					<p className="text-muted-foreground">
						No calendar: the check-in says nothing about sprints.
					</p>
				)}
			</fieldset>
			<div className="flex flex-wrap items-center gap-2">
				<label htmlFor="checkin-cap" className="text-muted-foreground w-40">
					Open milestones and epics, at most
				</label>
				<Input
					type="number"
					min={1}
					max={20}
					value={cap}
					onChange={(event) => setCap(event.target.value)}
					placeholder="No cap"
					className="w-24"
					id="checkin-cap"
					data-testid="checkin-cap"
				/>
			</div>
			<Button
				size="sm"
				type="submit"
				disabled={save.isPending || !!calendarError}
				data-testid="checkin-save"
			>
				Save
			</Button>
		</form>
	)
}
