import {
	queryOptions,
	useMutation,
	useQueryClient,
} from '@tanstack/react-query'
import { FeedbackListSchema } from '../../shared/feedback'
import { z } from 'zod'
import { adminFetch } from './api'

const key = ['admin', 'feedback']

export const feedbackQuery = (open: boolean) =>
	queryOptions({
		queryKey: [...key, open],
		queryFn: async () =>
			FeedbackListSchema.parse(
				await adminFetch(open ? 'feedback?open=1' : 'feedback')
			).projects,
	})

export const startTriage = async (project: string) =>
	z
		.object({ count: z.number() })
		.parse(
			await adminFetch('feedback/triage', { method: 'POST', json: { project } })
		).count

const useFeedbackChanged = () => {
	const queryClient = useQueryClient()
	return () => queryClient.invalidateQueries({ queryKey: key })
}

export const useSaveFeedbackSource = (project: string) =>
	useMutation({
		mutationFn: (url: string) =>
			adminFetch(`feedback/sources/${project}`, {
				method: 'PUT',
				json: { url },
			}),
		onSuccess: useFeedbackChanged(),
	})

export const useRemoveFeedbackSource = (project: string) =>
	useMutation({
		mutationFn: () =>
			adminFetch(`feedback/sources/${project}`, { method: 'DELETE' }),
		onSuccess: useFeedbackChanged(),
	})
