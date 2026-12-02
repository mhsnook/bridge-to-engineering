import * as v from 'valibot'
import { VERIFY_FRAMES, VERIFY_STEPS_MAX } from '../../shared/verify'

const Text = v.pipe(v.string(), v.trim(), v.minLength(1))
// The model's copy of VerifyPlanSchema (shared/verify.ts): Flue's tools
// take valibot. The room parses the plan again with the Zod schema, which
// is the one that counts; plan-input.test.ts keeps the two in step.
export const Short = (max: number) => v.pipe(Text, v.maxLength(max))
const Target = v.object({
	by: v.picklist(['text', 'testId', 'css']),
	value: Short(200),
})
export const PlanInput = v.object({
	goal: Short(200),
	frame: v.picklist(VERIFY_FRAMES),
	steps: v.pipe(
		v.array(
			v.variant('kind', [
				v.object({ kind: v.literal('visit'), to: Short(500) }),
				v.object({
					kind: v.literal('expect_text'),
					text: Short(200),
					absent: v.optional(v.boolean()),
				}),
				v.object({ kind: v.literal('click'), target: Target }),
				v.object({
					kind: v.literal('type'),
					target: Target,
					text: v.pipe(v.string(), v.maxLength(200)),
					submit: v.optional(v.boolean()),
				}),
				v.object({
					kind: v.literal('screenshot'),
					label: v.optional(Short(80)),
				}),
			])
		),
		v.minLength(1),
		v.maxLength(VERIFY_STEPS_MAX)
	),
})
