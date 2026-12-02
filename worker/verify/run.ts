import {
	GithubEventSchema,
	githubPrefix,
	mainRepo,
	projectOfPlace,
	type CardType,
	type MessageImageType,
	type ProjectType,
} from '../../shared/crew'
import {
	verifyOrigin,
	VERIFY_RUN_MS,
	type VerificationType,
	type VerifyPlanType,
	type VerifyStepResultType,
} from '../../shared/verify'
import type { Shot } from '../browser'
import { clip } from '../crew/steps'
import { stoppedAt, type VerifyExecutor } from './executor'
import type { MergedLine } from './store'

// The origin each project's checks may visit, for the projects that have
// one. `dev` comes from a dev build only.
export const checkOrigins = (
	projects: Array<Pick<ProjectType, 'key' | 'url'>>,
	dev = false
) =>
	new Map(
		projects.flatMap((project) => {
			const origin = verifyOrigin(project.url, dev)
			return origin ? [[project.key, origin] as const] : []
		})
	)

// The room's merged lines, with each one's repository. A line that does not
// parse, or whose project is gone, is left out.
export function toMergedLines(
	rows: Array<{ id: string; at: string; place: string; github: string }>,
	projects: Array<Pick<ProjectType, 'key' | 'repos'>>
): Array<MergedLine & { repo: string }> {
	return rows.flatMap((row) => {
		const project = projects.find(
			(item) => item.key === projectOfPlace(row.place as never)
		)
		let event
		try {
			event = GithubEventSchema.safeParse(JSON.parse(row.github)).data
		} catch {
			return []
		}
		const repo = event?.repo ?? (project ? mainRepo(project) : null)
		if (!project || !event?.sha || !repo) return []
		return [
			{
				messageId: row.id,
				at: row.at,
				project: project.key,
				event: { ...event, sha: event.sha },
				repo,
			},
		]
	})
}

// Runs a plan with `executor` and keeps each screenshot with `save`. An
// executor that throws, or runs past VERIFY_RUN_MS, fails the check with a
// reason instead of leaving it running.
export async function runCheck(input: {
	plan: VerifyPlanType
	origin: string
	executor: VerifyExecutor
	save: (shot: Shot) => MessageImageType | null
	runMs?: number
}): Promise<Array<VerifyStepResultType>> {
	const { plan, origin, executor, save } = input
	const signal = AbortSignal.timeout(input.runMs ?? VERIFY_RUN_MS)
	let outcomes
	try {
		// An executor that ignores the signal still ends here at the limit.
		outcomes = await Promise.race([
			executor.run(plan, origin, signal),
			new Promise<never>((_, reject) => {
				const stop = () => reject(new Error('aborted'))
				if (signal.aborted) stop()
				else signal.addEventListener('abort', stop, { once: true })
			}),
		])
	} catch (error) {
		outcomes = stoppedAt(
			plan,
			[],
			signal.aborted
				? 'The run went over its time limit.'
				: `The browser could not run: ${clip(error instanceof Error ? error.message : String(error), 200)}`
		)
	}
	return plan.steps.map((_, index) => {
		const outcome = outcomes[index] ?? {
			status: 'skipped' as const,
			detail: null,
			shot: null,
			ms: 0,
		}
		let image: MessageImageType | null = null
		if (outcome.shot) {
			try {
				image = save(outcome.shot)
			} catch (error) {
				console.error('Could not keep a check screenshot', error)
			}
		}
		return {
			status: outcome.status,
			detail: outcome.detail,
			image,
			ms: outcome.ms,
		}
	})
}

// The card a failed check posts in its project's room. A pass posts
// nothing: its pull request's line shows it.
export function failureCard(
	check: VerificationType,
	projects: Array<Pick<ProjectType, 'key' | 'repos'>>
): { body: string; card: CardType } {
	const ref = `${githubPrefix(projects, check)}#${check.number}`
	return {
		body: check.reason ?? 'A step failed.',
		card: {
			kind: 'verification',
			title: `Check failed on production: PR ${ref}`,
			actions: [],
			ref: null,
			verification: check.id,
		},
	}
}
