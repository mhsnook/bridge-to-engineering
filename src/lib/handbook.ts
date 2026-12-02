import {
	queryOptions,
	useMutation,
	useQueryClient,
} from '@tanstack/react-query'
import {
	HandbookSchema,
	type HandbookDocumentInputType,
	type HandbookEditType,
	type SuggestionStateInputType,
} from '../../shared/handbook'
import { adminFetch } from './api'
import { documentsQuery } from './crew'

// The crew's handbook: its documents in order, with their readers, and the
// agents' suggestions. The live socket's `handbook` event keeps it current.
export const handbookQuery = () =>
	queryOptions({
		queryKey: ['crew', 'handbook'],
		queryFn: async () =>
			HandbookSchema.parse(await adminFetch('crew/handbook')),
		staleTime: Infinity,
	})

const useHandbookMutation = <T, R = unknown>(
	request: (input: T) => Promise<R>
) => {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: request,
		onSuccess: () =>
			Promise.all([
				queryClient.invalidateQueries({ queryKey: handbookQuery().queryKey }),
				queryClient.invalidateQueries({ queryKey: documentsQuery().queryKey }),
			]),
	})
}

export const useAddHandbookDocument = () =>
	useHandbookMutation(
		(input: HandbookDocumentInputType) =>
			adminFetch('crew/handbook', { method: 'POST', json: input }) as Promise<{
				id: number
			}>
	)

export const useEditHandbookDocument = (id: number) =>
	useHandbookMutation((edit: HandbookEditType) =>
		adminFetch(`crew/handbook/${id}`, { method: 'PUT', json: edit })
	)

export const useOrderHandbook = () =>
	useHandbookMutation((ids: Array<number>) =>
		adminFetch('crew/handbook/order', { method: 'PUT', json: { ids } })
	)

export const useSettleSuggestion = (id: number) =>
	useHandbookMutation((input: SuggestionStateInputType) =>
		adminFetch(`crew/handbook/suggestions/${id}`, {
			method: 'PUT',
			json: input,
		})
	)
