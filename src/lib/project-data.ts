import {
	queryOptions,
	useMutation,
	useQueryClient,
} from '@tanstack/react-query'
import {
	DataReadersSchema,
	hasActivity,
	type DataReadersType,
	type ProjectDataInputType,
} from '../../shared/project-data'
import { adminFetch } from './api'

// Every project's database reader, and the bindings a reader may name. The
// live socket keeps it current.
export const dataReadersQuery = () =>
	queryOptions({
		queryKey: ['crew', 'project-data'],
		queryFn: async () => DataReadersSchema.parse(await adminFetch('data')),
		staleTime: Infinity,
	})

const useReadersChanged = () => {
	const queryClient = useQueryClient()
	return () =>
		void queryClient.invalidateQueries({
			queryKey: dataReadersQuery().queryKey,
		})
}

export const useSetProjectData = (project: string) =>
	useMutation({
		mutationFn: (input: ProjectDataInputType) =>
			adminFetch(`projects/${project}/data`, { method: 'PUT', json: input }),
		onSuccess: useReadersChanged(),
	})

export const useRemoveProjectData = (project: string) =>
	useMutation({
		mutationFn: () =>
			adminFetch(`projects/${project}/data`, { method: 'DELETE' }),
		onSuccess: useReadersChanged(),
	})

// The projects the Activity page and the charts can show, in the projects'
// order.
export const activityProjects = (data: DataReadersType) =>
	data.readers.filter(hasActivity).map((reader) => reader.project)
