import {
	queryOptions,
	useMutation,
	useQueryClient,
} from '@tanstack/react-query'
import { z } from 'zod'
import { FocusSchema, type FocusInputType } from '../../shared/focus'
import { adminFetch } from './api'

// Every project's focus, with a default for a project the admin has not set
// one for. The live socket keeps it current.
export const focusQuery = () =>
	queryOptions({
		queryKey: ['crew', 'focus'],
		queryFn: async () => z.array(FocusSchema).parse(await adminFetch('focus')),
		staleTime: Infinity,
	})

export const useSetFocus = (project: string) => {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: (focus: FocusInputType) =>
			adminFetch(`projects/${project}/focus`, { method: 'PUT', json: focus }),
		// Not awaited, so the form that saved closes before the refetch lands;
		// an open form that sees a newer focus says it was saved elsewhere.
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: focusQuery().queryKey })
		},
	})
}
