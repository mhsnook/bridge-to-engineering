// A link that opens a new Claude Code session on the web with a prompt and a
// repository filled in. The parameters are claude.ai/code's "Pre-fill
// sessions" (code.claude.com/docs/en/web-quickstart). Nothing is sent until
// the admin presses send there.

const CLAUDE_CODE = 'https://claude.ai/code'

export const TITLE_MAX = 120
export const PROMPT_MAX = 2000

// toWellFormed: encodeURIComponent throws on a lone surrogate, which a cut
// through an emoji, or a title from GitHub, can leave.
const clip = (text: string, max: number) =>
	(text.length > max
		? `${text.slice(0, max - 1).trimEnd()}…`
		: text
	).toWellFormed()

// GitHub titles and parked items are anyone's text: one line, clipped.
export const oneLine = (text: string, max: number) =>
	clip(text.replace(/[\s\p{Cc}]+/gu, ' ').trim(), max)

export function claudeSessionUrl({
	prompt,
	repo,
}: {
	prompt: string
	repo?: string | null
}) {
	// encodeURIComponent, not URLSearchParams: its "+" for a space reads as a
	// literal plus to a decoder that is not a form decoder.
	const params = [`prompt=${encodeURIComponent(clip(prompt, PROMPT_MAX))}`]
	if (repo) params.push(`repositories=${encodeURIComponent(repo)}`)
	return `${CLAUDE_CODE}?${params.join('&')}`
}

export const issuePrompt = ({
	repo,
	number,
	title,
	url,
}: {
	repo: string
	number: number
	title: string
	url: string
}) => `Please address ${repo}#${number}: ${oneLine(title, TITLE_MAX)} (${url})`

export const parkedPrompt = ({
	repo,
	number,
	prUrl,
	text,
}: {
	repo: string
	number: number
	prUrl: string
	text: string
}) =>
	`Please address an item left unchecked on ${repo}#${number} (${prUrl}): ${oneLine(text, 500)}`
