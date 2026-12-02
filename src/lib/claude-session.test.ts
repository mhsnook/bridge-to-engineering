import { describe, expect, it } from 'vitest'
import {
	PROMPT_MAX,
	TITLE_MAX,
	claudeSessionUrl,
	issuePrompt,
	oneLine,
	parkedPrompt,
} from './claude-session'

const promptOf = (url: string) =>
	decodeURIComponent(/[?&]prompt=([^&]*)/.exec(url)?.[1] ?? '')

describe('claudeSessionUrl', () => {
	it('fills in the prompt and preselects the repository', () => {
		const url = claudeSessionUrl({
			prompt: 'Please address mhsnook/sunlo#901: Fix it',
			repo: 'mhsnook/sunlo',
		})
		expect(url).toBe(
			'https://claude.ai/code?prompt=Please%20address%20mhsnook%2Fsunlo%23901%3A%20Fix%20it&repositories=mhsnook%2Fsunlo'
		)
	})

	it('leaves the repository out when there is none', () => {
		expect(claudeSessionUrl({ prompt: 'hi', repo: null })).toBe(
			'https://claude.ai/code?prompt=hi'
		)
	})

	it('keeps a hostile title inside the prompt parameter', () => {
		const prompt = 'a&repositories=evil/repo#x?y=1 + 100%'
		const url = new URL(claudeSessionUrl({ prompt, repo: 'o/n' }))
		expect(url.origin).toBe('https://claude.ai')
		expect(url.searchParams.get('prompt')).toBe(prompt)
		expect(url.searchParams.getAll('repositories')).toEqual(['o/n'])
		expect(url.hash).toBe('')
	})

	it('clips a long prompt without breaking an emoji', () => {
		const prompt = 'a'.repeat(PROMPT_MAX - 2) + '😀'.repeat(10)
		const text = promptOf(claudeSessionUrl({ prompt }))
		expect(text.length).toBeLessThanOrEqual(PROMPT_MAX)
		expect(text.endsWith('…')).toBe(true)
	})

	it('survives a lone surrogate from GitHub', () => {
		expect(() => claudeSessionUrl({ prompt: 'bad \ud800 title' })).not.toThrow()
	})
})

describe('oneLine', () => {
	it('folds newlines and control characters into spaces', () => {
		expect(oneLine(' Fix\r\nthe\tbug\u0000\u001b[31m now ', 100)).toBe(
			'Fix the bug [31m now'
		)
	})
})

describe('issuePrompt', () => {
	it("names the repository, the number, the title and the issue's URL", () => {
		expect(
			issuePrompt({
				repo: 'mhsnook/sunlo',
				number: 901,
				title: 'Cards\nflicker',
				url: 'https://github.com/mhsnook/sunlo/issues/901',
			})
		).toBe(
			'Please address mhsnook/sunlo#901: Cards flicker (https://github.com/mhsnook/sunlo/issues/901)'
		)
	})

	it('clips a long title', () => {
		const prompt = issuePrompt({
			repo: 'o/n',
			number: 1,
			title: 'x'.repeat(500),
			url: 'https://github.com/o/n/issues/1',
		})
		expect(prompt).toContain(`${'x'.repeat(TITLE_MAX - 1)}… (`)
	})
})

describe('parkedPrompt', () => {
	it('names the pull request that left the item, on one line', () => {
		expect(
			parkedPrompt({
				repo: 'mhsnook/sunlo',
				number: 852,
				prUrl: 'https://github.com/mhsnook/sunlo/pull/852',
				text: 'Test the\nempty state',
			})
		).toBe(
			'Please address an item left unchecked on mhsnook/sunlo#852 (https://github.com/mhsnook/sunlo/pull/852): Test the empty state'
		)
	})
})
