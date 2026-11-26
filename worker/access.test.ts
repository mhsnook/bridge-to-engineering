import { describe, expect, it } from 'vitest'
import { generateKeyPair, SignJWT } from 'jose'
import { accessIdentity } from './access'

const env = {
	ACCESS_TEAM_DOMAIN: 'https://team.cloudflareaccess.com',
	ACCESS_AUD: 'aud-tag',
}
const { publicKey, privateKey } = await generateKeyPair('RS256')

const sign = (
	claims: Record<string, unknown>,
	options: { issuer?: string; audience?: string; key?: CryptoKey } = {}
) =>
	new SignJWT(claims)
		.setProtectedHeader({ alg: 'RS256' })
		.setSubject('user-1')
		.setIssuer(options.issuer ?? env.ACCESS_TEAM_DOMAIN)
		.setAudience(options.audience ?? env.ACCESS_AUD)
		.setExpirationTime('5m')
		.sign(options.key ?? privateKey)

describe('accessIdentity', () => {
	it('reads the admin from a token Access signed for this application', async () => {
		const token = await sign({ email: 'em@example.test' })
		expect(await accessIdentity(env, token, publicKey)).toEqual({
			sub: 'user-1',
			email: 'em@example.test',
		})
	})

	it('refuses a token for another application, team or key', async () => {
		const other = await generateKeyPair('RS256')
		const email = { email: 'em@example.test' }
		for (const token of [
			await sign(email, { audience: 'another-app' }),
			await sign(email, { issuer: 'https://evil.cloudflareaccess.com' }),
			await sign(email, { key: other.privateKey }),
			'not-a-token',
			undefined,
		]) {
			expect(await accessIdentity(env, token, publicKey)).toBeNull()
		}
	})

	it('refuses a token with no email, such as a service token', async () => {
		expect(await accessIdentity(env, await sign({}), publicKey)).toBeNull()
	})

	it('refuses everything until Access is configured', async () => {
		const token = await sign({ email: 'em@example.test' })
		expect(
			await accessIdentity({ ...env, ACCESS_AUD: '' }, token, publicKey)
		).toBeNull()
		expect(
			await accessIdentity({ ...env, ACCESS_TEAM_DOMAIN: '' }, token, publicKey)
		).toBeNull()
	})
})
