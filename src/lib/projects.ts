import {
	queryOptions,
	useMutation,
	useQueryClient,
} from '@tanstack/react-query'
import { z } from 'zod'
import { ProjectSchema, type ProjectType } from '../../shared/crew'
import { adminFetch } from './api'

const key = ['admin', 'projects']

export const projectsQuery = () =>
	queryOptions({
		queryKey: key,
		queryFn: async () =>
			z
				.object({ projects: z.array(ProjectSchema) })
				.parse(await adminFetch('projects')).projects,
	})

// The room snapshot carries the repository that "#854" links to, so it
// changes with the projects.
const useProjectsChanged = () => {
	const queryClient = useQueryClient()
	return () => queryClient.invalidateQueries({ queryKey: ['admin'] })
}

export const useSaveProject = (isNew: boolean) =>
	useMutation({
		mutationFn: (project: ProjectType) =>
			isNew
				? adminFetch('projects', { method: 'POST', json: project })
				: adminFetch(`projects/${project.key}`, {
						method: 'PUT',
						json: project,
					}),
		onSuccess: useProjectsChanged(),
	})

export const useRemoveProject = () =>
	useMutation({
		mutationFn: (projectKey: string) =>
			adminFetch(`projects/${projectKey}`, { method: 'DELETE' }),
		onSuccess: useProjectsChanged(),
	})
