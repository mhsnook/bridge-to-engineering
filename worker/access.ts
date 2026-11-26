import { createRemoteJWKSet, jwtVerify } from 'jose'

export type AccessIdentity = { sub: string; email: string }

let keys: { teamDomain: string; set: ReturnType<typeof createRemoteJWKSet> }
// One key set per isolate, so jose reuses the keys it fetched.
function keysFor(teamDomain: string) {
	if (keys?.teamDomain !== teamDomain) {
		keys = {
			teamDomain,
			set: createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`)),
		}
	}
	return keys.set
}

// The token Cloudflare Access adds to every request it lets through. Null
// means the request did not come through this app's Access application.
export async function accessIdentity(
	env: { ACCESS_TEAM_DOMAIN: string; ACCESS_AUD: string },
	token: string | undefined,
	keySet: Parameters<typeof jwtVerify>[1] = keysFor(env.ACCESS_TEAM_DOMAIN)
): Promise<AccessIdentity | null> {
	if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null
	try {
		const { payload } = await jwtVerify(token, keySet, {
			issuer: env.ACCESS_TEAM_DOMAIN,
			audience: env.ACCESS_AUD,
		})
		const email = payload.email
		if (!payload.sub || typeof email !== 'string') return null
		return { sub: payload.sub, email }
	} catch {
		return null
	}
}
