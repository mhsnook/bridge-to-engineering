import { defineTool } from '@flue/runtime'
import * as v from 'valibot'
import { displayName, handleOf, type CrewKey } from '../../shared/crew'
import {
	ADOPTION_NOTE_MAX,
	STANDARD_DETECT_MAX,
	STANDARD_NAME_MAX,
	STANDARD_NOTES_MAX,
	STANDARD_RULE_MAX,
	STANDARD_TEMPLATE_MAX,
} from '../../shared/standards'
import type { RunKey } from '../../worker/crew/runs'
import { roomFor } from '../crew'
import { Text } from './posting'

const Standard = v.union([
	v.pipe(v.number(), v.integer()),
	v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(STANDARD_NAME_MAX)),
])

const Body = (max: number) => v.pipe(v.string(), v.trim(), v.maxLength(max))

// Reading the fleet standards, recording where a repository stands, and
// proposing one. Every agent has them; none can sign off on a repository
// that differs from a standard, which is the admin's alone.
export function standardTools(agent: CrewKey, run: RunKey) {
	const readStandard = defineTool({
		name: 'read_standard',
		description:
			'Read a fleet standard in full, by its id or name: the rule, how to detect the old pattern, the minimal and fuller templates, the notes from adopting it, and where every repository of every project stands.',
		input: v.object({ standard: Standard }),
		async run({ data }) {
			const text = await (await roomFor()).readStandard(data.standard)
			if (!text) throw new Error(`No standard "${data.standard}".`)
			return { output: { standard: text } }
		},
	})

	const setAdoption = defineTool({
		name: 'set_adoption',
		description: `Record where one repository stands on a standard: "meets" it, "delegated" (say to what in \`note\`, such as "the org-wide workflow in mhsnook/.github"), or "not-yet" (with a note on what is left, or the issue that tracks it). Only the admin can record that a repository differs from a standard; when you think one should, ask them, with the reason. The room lists each change in your run's receipt.`,
		input: v.object({
			standard: Standard,
			repo: v.pipe(v.string(), v.trim(), v.regex(/^[\w.-]+\/[\w.-]+$/)),
			state: v.picklist(['meets', 'delegated', 'not-yet']),
			note: v.optional(Body(ADOPTION_NOTE_MAX), ''),
		}),
		async run({ data }) {
			if (data.state === 'delegated' && !data.note) {
				throw new Error('Say in `note` what the standard is delegated to.')
			}
			const set = await (
				await roomFor()
			).setAdoptionByAgent(agent, run, data.standard, {
				repo: data.repo,
				state: data.state,
				note: data.note,
				reviewAt: null,
			})
			if (!set.ok) throw new Error(set.error)
			return { output: { ok: true } }
		},
	})

	const noteStandard = defineTool({
		name: 'note_standard',
		description:
			'Rewrite a standard\'s "notes from adopting it": what you learned on one repository that makes the next one faster, such as where the old pattern really hides or which part of the template needed changing. Read the standard first and keep what is still true, since this replaces the notes.',
		input: v.object({
			standard: Standard,
			notes: Body(STANDARD_NOTES_MAX),
		}),
		async run({ data }) {
			const noted = await (
				await roomFor()
			).noteStandardByAgent(agent, run, data.standard, data.notes)
			if (!noted.ok) throw new Error(noted.error)
			return { output: { ok: true } }
		},
	})

	const proposeStandard = defineTool({
		name: 'propose_standard',
		description:
			'Propose a fleet standard: a practice every repository of every project should adopt. It reaches the admin as a card, and counts only once they keep it. Give it a short name, the rule in a sentence or two, how to detect the old pattern (a path, a grep, a thing to look for), and a minimal and a fuller template in Markdown.',
		input: v.object({
			name: v.pipe(Text, v.maxLength(STANDARD_NAME_MAX)),
			rule: v.pipe(Text, v.maxLength(STANDARD_RULE_MAX)),
			detect: v.optional(Body(STANDARD_DETECT_MAX), ''),
			minimal: v.optional(Body(STANDARD_TEMPLATE_MAX), ''),
			fuller: v.optional(Body(STANDARD_TEMPLATE_MAX), ''),
			why: v.pipe(Text, v.maxLength(600)),
		}),
		durable: true,
		async run({ data, step }) {
			const { why, ...standard } = data
			const proposed = await step.do('propose', async () =>
				(await roomFor()).proposeStandard({
					author: agent,
					run,
					standard,
					why,
				})
			)
			if (!proposed.ok) throw new Error(proposed.error)
			return { output: { messageId: proposed.messageId } }
		},
	})

	return [readStandard, setAdoption, noteStandard, proposeStandard]
}

export const STANDARDS_NOTES = `## Fleet standards

The admin keeps fleet standards: practices every repository of every project should adopt, each with a rule, how to detect the old pattern, and a minimal and a fuller template. Your <crew-context> has a line for each project, and the standards of the project whose room woke you. Each repository meets a standard, delegates it to something else, differs from it with the admin's sign-off, or has not got to it yet. Record what you learn with set_adoption; only the admin signs off on a repository that differs. Propose a standard with propose_standard when a practice should hold everywhere.

### Sweeping a standard

When the admin asks you to sweep a standard, it is a to-do, and your <crew-context> lists the repositories nobody has started on yet. No agent can read a repository's code yet, so for each open repository:
1. read_standard, and use its notes from adopting it.
2. Draft an issue on that repository with draft_issue: the rule, how to detect the old pattern, and the template, the minimal one unless the repository needs more. The admin files it, and a Claude Code session does the work.
3. set_adoption to "not-yet" with a note that the issue is drafted, so no run drafts it twice; when the admin files it, put its number in the note. When a repository already meets the standard, or delegates it, record that instead.
4. After the first repository, write what you learned with note_standard, so the next goes faster.
Mark the to-do done when your <crew-context> lists none left to start on. Ask ${displayName('product-1')} (@${handleOf('product-1')}) when you cannot draft on GitHub yourself.`
