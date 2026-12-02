import type { VerifyPlanType, VerifyStepResultType } from '../../shared/verify'
import type { Shot } from '../browser'

// The seam between deciding what to check, which is the room's and its
// agents', and checking it, which an executor does. An executor takes a
// plan as VerifyPlanSchema has it, with nothing of the browser in it, so
// another one (such as scenetest-cloud's) can take the same plan.

// What one step did. `shot` is a screenshot: each screenshot step's, and
// the page as it was when a step failed. The room keeps it in its image
// store.
export type VerifyStepOutcome = Omit<VerifyStepResultType, 'image'> & {
	shot: Shot | null
}

export interface VerifyExecutor {
	// Walks `plan` on `origin` and answers one outcome per step, in order:
	// after a failed step, the rest are skipped. A step that fails is an
	// outcome, not an error; this throws only when no step could run, such
	// as when there is no browser. It must stay on `origin`: a navigation
	// anywhere else fails the step. `signal` aborts the whole run.
	run(
		plan: VerifyPlanType,
		origin: string,
		signal: AbortSignal
	): Promise<Array<VerifyStepOutcome>>
}

// The outcomes of a run that stopped at step `index`, which failed with
// `detail`: what ran before it, then the rest skipped.
export function stoppedAt(
	plan: VerifyPlanType,
	done: Array<VerifyStepOutcome>,
	detail: string,
	shot: Shot | null = null,
	ms = 0
): Array<VerifyStepOutcome> {
	return plan.steps.map((_, index) =>
		index < done.length
			? done[index]
			: index === done.length
				? { status: 'failed', detail, shot, ms }
				: { status: 'skipped', detail: null, shot: null, ms: 0 }
	)
}
