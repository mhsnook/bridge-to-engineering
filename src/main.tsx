import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createRouter, RouterProvider } from '@tanstack/react-router'
import {
	MutationCache,
	QueryCache,
	QueryClient,
	QueryClientProvider,
} from '@tanstack/react-query'
import { ThemeProvider } from '@/components/theme-provider'
import { Loader } from '@/components/ui/loader'
import { RouteError } from './components/route-error'
import { SignedOutError } from './lib/api'
import { revokePictureUrls } from './lib/crew'
import { routeTree } from './routeTree.gen'

import './styles.css'

const reloadWhenSignedOut = (error: Error) => {
	if (error instanceof SignedOutError) window.location.reload()
}
const queryClient = new QueryClient({
	queryCache: new QueryCache({ onError: reloadWhenSignedOut }),
	mutationCache: new MutationCache({ onError: reloadWhenSignedOut }),
	defaultOptions: {
		queries: { staleTime: 60_000, refetchOnWindowFocus: false },
	},
})
revokePictureUrls(queryClient)

const router = createRouter({
	routeTree,
	context: { queryClient },
	defaultPreload: 'intent',
	defaultPendingComponent: () => (
		<Loader size={48} className="mt-20 opacity-50" />
	),
	defaultErrorComponent: RouteError,
})

declare module '@tanstack/react-router' {
	interface Register {
		router: typeof router
	}
}

createRoot(document.getElementById('root')!).render(
	<StrictMode>
		<ThemeProvider defaultTheme="system">
			<QueryClientProvider client={queryClient}>
				<RouterProvider router={router} />
			</QueryClientProvider>
		</ThemeProvider>
	</StrictMode>
)
