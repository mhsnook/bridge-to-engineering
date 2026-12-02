import {
	queryOptions,
	useMutation,
	useQueryClient,
} from '@tanstack/react-query'
import type { CrewKey } from '../../shared/crew'
import {
	StandardsSchema,
	type AdoptionInputType,
	type StandardEditType,
	type StandardInputType,
} from '../../shared/standards'
import { adminFetch } from './api'

// Every fleet standard and every repository's adoption. The live socket's
// `standards` event keeps it current.
export const standardsQuery = () =>
	queryOptions({
		queryKey: ['crew', 'standards'],
		queryFn: async () => StandardsSchema.parse(await adminFetch('standards')),
		staleTime: Infinity,
	})

const useStandardsMutation = <T>(request: (input: T) => Promise<unknown>) => {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: request,
		onSuccess: () => {
			void queryClient.invalidateQueries({
				queryKey: standardsQuery().queryKey,
			})
		},
	})
}

export const useAddStandard = () =>
	useStandardsMutation((standard: StandardInputType) =>
		adminFetch('standards', { method: 'POST', json: standard })
	)

export const useEditStandard = (id: number) =>
	useStandardsMutation((standard: StandardEditType) =>
		adminFetch(`standards/${id}`, { method: 'PUT', json: standard })
	)

export const useSetAdoption = (id: number) =>
	useStandardsMutation((adoption: AdoptionInputType) =>
		adminFetch(`standards/${id}/adoption`, { method: 'PUT', json: adoption })
	)

export const useSweep = (id: number) =>
	useStandardsMutation((agent: CrewKey) =>
		adminFetch(`standards/${id}/sweep`, { method: 'POST', json: { agent } })
	)
