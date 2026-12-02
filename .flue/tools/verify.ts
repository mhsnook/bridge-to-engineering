import { defineTool } from '@flue/runtime'
import * as v from 'valibot'
import type { CrewKey } from '../../shared/crew'
import { VERIFICATIONS_PER_HOUR, VERIFY_STEPS_MAX } from '../../shared/verify'
import { PlanInput, Short } from '../../worker/verify/plan-input'
import { roomFor } from '../crew'

const Id = v.pipe(v.number(), v.integer())

// The deciding seat's tools for the offers under "Merged and live" in its
// briefing.
export function verifyTools(agent: CrewKey) {
	const plan = defineTool({
		name: 'plan_verification',
		description: `Have a browser check a merged pull request on production: \`id\` is a verification under "Merged and live" in your <crew-context>. Write what the change should have made true as a short plan of at most ${VERIFY_STEPS_MAX} steps, starting with a visit: visit \`to\` a path from the root of the project's site, such as /learn (or a whole URL on it; nothing else is allowed); expect_text, with \`absent: true\` to expect it gone; click or type into a \`target\` found by its visible \`text\`, its data-testid (\`testId\`) or a \`css\` selector, with \`submit\` to press Enter; and screenshot, to keep a picture for the admin. The browser is signed out, in a phone (390×844) or desktop (1440×900) frame. Type only what a visitor would: never a password, a token or anyone's personal data. The room runs the plan soon after, up to ${VERIFICATIONS_PER_HOUR} an hour; a failure goes on a card in the project's room, a pass shows on the pull request's line, and you hear the outcome on your next run.`,
		input: v.object({ id: Id, plan: PlanInput }),
		async run({ data }) {
			const result = await (
				await roomFor()
			).planVerification(agent, data.id, data.plan)
			if (!result.ok) throw new Error(result.error)
			return {
				output: `Planned. The browser checks verification ${data.id} on ${result.origin} shortly.`,
			}
		},
	})

	const skip = defineTool({
		name: 'skip_verification',
		description:
			'Decide that a merged pull request is not worth a browser check, with one line on why, such as "Only tests changed" or "The page is behind sign-in". `id` is a verification under "Merged and live" in your <crew-context>. The reason shows on the pull request\'s line.',
		input: v.object({ id: Id, reason: Short(300) }),
		async run({ data }) {
			const result = await (
				await roomFor()
			).skipVerification(agent, data.id, data.reason)
			if (!result.ok) throw new Error(result.error)
			return { output: `Skipped verification ${data.id}.` }
		},
	})

	return [plan, skip]
}
