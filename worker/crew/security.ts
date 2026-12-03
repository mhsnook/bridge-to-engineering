import { z } from 'zod'

// What the crew reads of a Dependabot alert. The summary comes from GitHub's
// advisory database and the package and manifest from the repository, so
// the tool hands them over as quoted data.
export type SecurityAlertType = {
	number: number
	severity: string
	package: string
	ecosystem: string
	manifest: string | null
	summary: string
	advisory: string
	cve: string | null
	fixedIn: string | null
	openedAt: string
	url: string
}

// The most a tool call returns, most severe first.
export const ALERTS_MAX = 30
const SUMMARY_MAX = 200

const RawAlertSchema = z.object({
	number: z.number().int(),
	html_url: z.string(),
	created_at: z.string(),
	dependency: z
		.object({
			package: z.object({ name: z.string(), ecosystem: z.string() }).nullish(),
			manifest_path: z.string().nullish(),
		})
		.nullish(),
	security_advisory: z.object({
		ghsa_id: z.string(),
		cve_id: z.string().nullish(),
		summary: z.string(),
		severity: z.string(),
	}),
	security_vulnerability: z
		.object({
			first_patched_version: z.object({ identifier: z.string() }).nullish(),
		})
		.nullish(),
})

const oneLine = (text: string, max: number) => {
	const line = text
		.replace(/[\p{Cc}\p{Cf}]/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim()
	return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

const severityRank = ['critical', 'high', 'medium', 'low']
const rank = (severity: string) => {
	const at = severityRank.indexOf(severity)
	return at === -1 ? severityRank.length : at
}

// Every alert, most severe first. Alerts GitHub returned in a shape this
// code does not know are dropped, and an alert read twice counts once.
function parseAlerts(raw: Array<unknown>): Array<SecurityAlertType> {
	const seen = new Set<number>()
	return raw
		.flatMap((one) => {
			const parsed = RawAlertSchema.safeParse(one)
			if (!parsed.success) return []
			const alert = parsed.data
			if (seen.has(alert.number)) return []
			seen.add(alert.number)
			const advisory = alert.security_advisory
			return [
				{
					number: alert.number,
					severity: oneLine(advisory.severity, 20),
					package: oneLine(alert.dependency?.package?.name ?? 'unknown', 120),
					ecosystem: oneLine(
						alert.dependency?.package?.ecosystem ?? 'unknown',
						40
					),
					manifest: alert.dependency?.manifest_path
						? oneLine(alert.dependency.manifest_path, 200)
						: null,
					summary: oneLine(advisory.summary, SUMMARY_MAX),
					advisory: oneLine(advisory.ghsa_id, 40),
					cve: advisory.cve_id ? oneLine(advisory.cve_id, 40) : null,
					fixedIn: alert.security_vulnerability?.first_patched_version
						?.identifier
						? oneLine(
								alert.security_vulnerability.first_patched_version.identifier,
								60
							)
						: null,
					openedAt: alert.created_at,
					url: alert.html_url,
				},
			]
		})
		.toSorted(
			(a, b) =>
				rank(a.severity) - rank(b.severity) ||
				a.openedAt.localeCompare(b.openedAt)
		)
}

// What security_alerts hands over: at most ALERTS_MAX, and how many more.
export function readAlerts(raw: Array<unknown>): {
	alerts: Array<SecurityAlertType>
	more: number
} {
	const alerts = parseAlerts(raw)
	return {
		alerts: alerts.slice(0, ALERTS_MAX),
		more: Math.max(0, alerts.length - ALERTS_MAX),
	}
}

// What the agent hears when GitHub refuses, in words that say what to fix.
export function alertsRefusal(error: unknown, repo: string) {
	const status =
		typeof error === 'object' && error && 'status' in error
			? Number(error.status)
			: null
	const message = error instanceof Error ? error.message : ''
	if (status === 403 && /disabled/i.test(message)) {
		return `Dependabot alerts are turned off for ${repo}. The admin turns them on in the repository's Settings, under Code security.`
	}
	if (status === 403) {
		return `The GitHub App cannot read Dependabot alerts on ${repo}: it needs the repository permission "Dependabot alerts: Read-only", which the admin grants on the App's page, and then accepts on its installation (README, "GitHub: milestones and epics"). Tell the admin; do not retry until they have.`
	}
	if (status === 404) {
		return `GitHub does not show ${repo} to the App. Check that the App is installed on it.`
	}
	return `GitHub would not list the alerts on ${repo}${status ? ` (${status})` : ''}. Try once more later.`
}

// One page of open alerts, counted by severity. `complete` is false when
// GitHub had more than the page held.
export function alertCounts(raw: Array<unknown>, page = 100) {
	const bySeverity: Record<string, number> = {}
	for (const alert of parseAlerts(raw)) {
		bySeverity[alert.severity] = (bySeverity[alert.severity] ?? 0) + 1
	}
	return { bySeverity, complete: raw.length < page }
}
