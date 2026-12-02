import {
	queryOptions,
	useMutation,
	useQueryClient,
} from '@tanstack/react-query'
import { z } from 'zod'
import {
	KeptSchema,
	type KeptMoveType,
	type KeptRefType,
} from '../../shared/kept'
import { adminFetch } from './api'

// Everything the crew keeps, for the settings page. The live socket keeps
// it current (useCrewLive).
export const keptQuery = () =>
	queryOptions({
		queryKey: ['crew', 'kept'],
		queryFn: async () => KeptSchema.parse(await adminFetch('crew/kept')),
		staleTime: Infinity,
	})

const CountSchema = z.object({ count: z.number() })

function useKeptBatch<TInput>(send: (input: TInput) => Promise<unknown>) {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async (input: TInput) => CountSchema.parse(await send(input)),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: keptQuery().queryKey }),
	})
}

export const useDeleteKept = () =>
	useKeptBatch((items: Array<KeptRefType>) =>
		adminFetch('crew/kept/delete', { method: 'POST', json: { items } })
	)

export const useMoveKept = () =>
	useKeptBatch((input: KeptMoveType) =>
		adminFetch('crew/kept/move', { method: 'POST', json: input })
	)
