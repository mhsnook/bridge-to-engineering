import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'
import { adminFetch } from './api'

const MeSchema = z.object({
	uid: z.string(),
	email: z.string(),
	name: z.string(),
})

export const meQuery = () =>
	queryOptions({
		queryKey: ['admin', 'me'],
		queryFn: async () => MeSchema.parse(await adminFetch('me')),
		staleTime: Infinity,
	})

// Cloudflare Access ends the session and shows its own signed-out page.
export const signOut = () => window.location.assign('/cdn-cgi/access/logout')
