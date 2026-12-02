import puppeteer, {
	type Browser,
	type BrowserWorker,
	type Page,
} from '@cloudflare/puppeteer'
import {
	VERIFY_STEP_MS,
	type VerifyPlanType,
	type VerifyStepType,
	type VerifyTargetType,
} from '../../shared/verify'
import { capture, frames, type Shot } from '../browser'
import { clip } from '../crew/steps'
import {
	stoppedAt,
	type VerifyExecutor,
	type VerifyStepOutcome,
} from './executor'
import { blockedReason, looksLikeSignIn, onOrigin, visitUrl } from './plan'

// The executor on Browser Rendering, through @cloudflare/puppeteer: one
// signed-out browser session per run, in the plan's frame.
export function browserExecutor(
	binding: BrowserWorker,
	stepMs = VERIFY_STEP_MS
): VerifyExecutor {
	return {
		async run(plan, origin, signal) {
			const browser = await puppeteer.launch(binding)
			try {
				return await walk(browser, plan, origin, signal, stepMs)
			} finally {
				await browser.close().catch(() => undefined)
			}
		},
	}
}

// The page functions below run in the browser; the Worker has no DOM types.
declare const document: { body: { innerText: string } | null }
declare const window: { open: () => null }

class StepFailed extends Error {}

async function walk(
	browser: Browser,
	plan: VerifyPlanType,
	origin: string,
	signal: AbortSignal,
	stepMs: number
): Promise<Array<VerifyStepOutcome>> {
	// A page the site opens in a new tab has no guard of its own, so it is
	// closed as soon as it appears.
	browser.on('targetcreated', (target: { page(): Promise<Page | null> }) => {
		void target
			.page()
			.then((opened) => (opened && opened !== page ? opened.close() : null))
			.catch(() => undefined)
	})
	const page = await browser.newPage()
	await page.setViewport(frames[plan.frame])
	page.setDefaultTimeout(stepMs)
	page.setDefaultNavigationTimeout(stepMs)
	await page.evaluateOnNewDocument(() => {
		window.open = () => null
	})
	page.on('dialog', (dialog) => void dialog.dismiss().catch(() => undefined))
	// Every navigation of the page, redirects included, is checked here; one
	// off the origin is aborted and fails the step that caused it.
	let blocked: string | null = null
	await page.setRequestInterception(true)
	page.on('request', (request) => {
		if (request.isInterceptResolutionHandled()) return
		const url = request.url()
		if (
			request.isNavigationRequest() &&
			request.frame() === page.mainFrame() &&
			!onOrigin(url, origin)
		) {
			blocked ??= url
			void request.abort('blockedbyclient').catch(() => undefined)
			return
		}
		void request.continue().catch(() => undefined)
	})

	const done: Array<VerifyStepOutcome> = []
	for (const step of plan.steps) {
		const started = Date.now()
		try {
			// Each step acts on the page the one before it left.
			// oxlint-disable-next-line no-await-in-loop
			const shot = await withDeadline(
				runStep(page, step, origin, stepMs),
				stepMs + 2_000,
				signal
			)
			if (blocked) throw new StepFailed(blockedReason(blocked, origin))
			done.push({
				status: 'passed',
				detail: null,
				shot,
				ms: Date.now() - started,
			})
		} catch (error) {
			const detail = blocked
				? blockedReason(blocked, origin)
				: signal.aborted
					? 'The run went over its time limit.'
					: failureText(error)
			const ms = Date.now() - started
			// oxlint-disable-next-line no-await-in-loop
			return stoppedAt(plan, done, detail, await shotOf(page), ms)
		}
	}
	return done
}

async function runStep(
	page: Page,
	step: VerifyStepType,
	origin: string,
	stepMs: number
): Promise<Shot | null> {
	switch (step.kind) {
		case 'visit': {
			const url = visitUrl(step.to, origin)
			if (!url) throw new StepFailed(`${step.to} is not on ${origin}.`)
			const response = await page.goto(url, { waitUntil: 'networkidle2' })
			const status = response?.status() ?? 0
			const at = page.url()
			if (status === 401 || status === 403) {
				throw new StepFailed(
					`${pathOf(at)} answered ${status}: it needs sign-in, and the browser is signed out.`
				)
			}
			if (status >= 400)
				throw new StepFailed(`${pathOf(at)} answered ${status}.`)
			if (looksLikeSignIn(at) && !looksLikeSignIn(url)) {
				throw new StepFailed(
					`Hit a sign-in wall at ${pathOf(at)}: the browser is signed out, so it cannot check a page behind sign-in.`
				)
			}
			return null
		}
		case 'expect_text': {
			if (step.absent) {
				await settle(page)
				if (await pageHas(page, step.text)) {
					throw new StepFailed(`"${step.text}" is on ${pathOf(page.url())}.`)
				}
				return null
			}
			try {
				await page.waitForFunction(
					(text: string) =>
						(document.body?.innerText ?? '')
							.replace(/\s+/g, ' ')
							.toLowerCase()
							.includes(text),
					{ timeout: stepMs },
					normalize(step.text)
				)
			} catch {
				throw new StepFailed(
					`Did not find "${step.text}" on ${pathOf(page.url())}.`
				)
			}
			return null
		}
		case 'click': {
			const element = await find(page, step.target)
			await element.click()
			await settle(page)
			return null
		}
		case 'type': {
			const element = await find(page, step.target)
			await element.type(step.text)
			if (step.submit) await page.keyboard.press('Enter')
			await settle(page)
			return null
		}
		case 'screenshot':
			return capture(page)
	}
}

const normalize = (text: string) => text.replace(/\s+/g, ' ').toLowerCase()

const pageHas = async (page: Page, text: string) =>
	normalize(await page.evaluate(() => document.body?.innerText ?? '')).includes(
		normalize(text)
	)

// What a click or a submit set off: a navigation, or a fetch.
const settle = (page: Page) =>
	page
		.waitForNetworkIdle({ idleTime: 500, timeout: 5_000 })
		.catch(() => undefined)

export function selectorOf(target: VerifyTargetType) {
	const quoted = JSON.stringify(target.value)
	return target.by === 'text'
		? `::-p-text(${quoted})`
		: target.by === 'testId'
			? `[data-testid=${quoted}]`
			: target.value
}

const targetText = (target: VerifyTargetType) =>
	target.by === 'text'
		? `the text "${target.value}"`
		: target.by === 'testId'
			? `data-testid "${target.value}"`
			: `"${target.value}"`

async function find(page: Page, target: VerifyTargetType) {
	const element = await page
		.waitForSelector(selectorOf(target), { visible: true })
		.catch(() => null)
	if (!element) {
		throw new StepFailed(
			`Could not find ${targetText(target)} on ${pathOf(page.url())}.`
		)
	}
	return element
}

const pathOf = (url: string) =>
	URL.canParse(url) ? new URL(url).pathname || '/' : url

const failureText = (error: unknown) =>
	error instanceof StepFailed
		? error.message
		: clip(error instanceof Error ? error.message : String(error), 200)

const SHOT_MS = 5_000

// The page as a failed step left it, if a screenshot comes back in time.
const shotOf = (page: Page) =>
	Promise.race([
		capture(page),
		new Promise<null>((resolve) => setTimeout(() => resolve(null), SHOT_MS)),
	]).catch(() => null)

// Races a step against its own deadline and the run's.
function withDeadline<T>(
	work: Promise<T>,
	ms: number,
	signal: AbortSignal
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined
	let onAbort: (() => void) | undefined
	return Promise.race([
		work,
		new Promise<never>((_, reject) => {
			timer = setTimeout(
				() => reject(new StepFailed(`The step took over ${ms / 1000}s.`)),
				ms
			)
			onAbort = () =>
				reject(new StepFailed('The run went over its time limit.'))
			if (signal.aborted) onAbort()
			else signal.addEventListener('abort', onAbort, { once: true })
		}),
	]).finally(() => {
		clearTimeout(timer)
		if (onAbort) signal.removeEventListener('abort', onAbort)
	})
}
