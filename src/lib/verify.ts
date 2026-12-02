import {
	queryOptions,
	useMutation,
	useQueryClient,
} from '@tanstack/react-query'
import {
	VerificationsSchema,
	type VerificationType,
	type VerifyRequestType,
} from '../../shared/verify'
import { adminFetch } from './api'
import { sameRepo } from '../../shared/crew'

// Browser checks of merged pull requests. The live socket keeps this
// current with its `verification` event.
export const verificationsQuery = () =>
	queryOptions({
		queryKey: ['crew', 'verifications'],
		queryFn: async () =>
			VerificationsSchema.parse(await adminFetch('crew/verifications')),
		staleTime: Infinity,
	})

// The newest check of one pull request, which is its outcome.
export const latestCheck = (
	checks: Array<VerificationType> | undefined,
	at: { project: string; repo: string; number: number }
) =>
	checks?.find(
		(check) =>
			check.project === at.project &&
			sameRepo(check.repo, at.repo) &&
			check.number === at.number
	) ?? null

export function useRequestVerification() {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async (input: VerifyRequestType) =>
			(await adminFetch('crew/verifications', {
				method: 'POST',
				json: input,
			})) as { woke: boolean },
		onSuccess: () =>
			queryClient.invalidateQueries({
				queryKey: verificationsQuery().queryKey,
			}),
	})
}
