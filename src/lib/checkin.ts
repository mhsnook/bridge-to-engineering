import {
	queryOptions,
	useMutation,
	useQueryClient,
} from '@tanstack/react-query'
import {
	CheckinSettingsSchema,
	type CheckinSettingsInputType,
} from '../../shared/checkin'
import { adminFetch } from './api'

export const checkinSettingsQuery = () =>
	queryOptions({
		queryKey: ['crew', 'checkin'],
		queryFn: async () =>
			CheckinSettingsSchema.parse(await adminFetch('crew/checkin')),
		staleTime: Infinity,
	})

export function useSetCheckinSettings() {
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async (input: CheckinSettingsInputType) =>
			CheckinSettingsSchema.parse(
				await adminFetch('crew/checkin', { method: 'PUT', json: input })
			),
		onSuccess: (settings) =>
			queryClient.setQueryData(checkinSettingsQuery().queryKey, settings),
	})
}
