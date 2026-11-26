// The Worker answers /api on this origin, behind Cloudflare Access, whose
// cookie the browser sends by itself. A JSON body goes as `json`; any
// other body, such as a recording, as `body` with its own type.
// The Access session ran out. main.tsx reloads the page on this, because a
// fetch cannot follow Access to its sign-in page and a page load can.
export class SignedOutError extends Error {
	constructor() {
		super('Sign in to use this')
	}
}

export async function adminRequest(
	path: string,
	init: { method?: string; json?: unknown; body?: Blob } = {}
) {
	const contentType =
		init.json !== undefined ? 'application/json' : init.body?.type
	const res = await fetch(`/api/${path}`, {
		method: init.method,
		body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
		headers: contentType ? { 'content-type': contentType } : {},
	})
	if (res.status === 401) throw new SignedOutError()
	if (!res.ok) {
		const body = (await res.json().catch(() => null)) as {
			error?: string
		} | null
		throw new Error(body?.error ?? `The admin request failed (${res.status})`)
	}
	return res
}

export const adminFetch = async (
	path: string,
	init: { method?: string; json?: unknown; body?: Blob } = {}
) => (await adminRequest(path, init)).json() as Promise<unknown>
