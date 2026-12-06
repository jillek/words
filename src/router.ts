import { createRootRoute, createRoute, createRouter } from '@tanstack/react-router'
import App from './App'

const rootRoute = createRootRoute()
const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: App })
const googleCallbackRoute = createRoute({ getParentRoute: () => rootRoute, path: '/auth/google/callback', component: App })
export const router = createRouter({ routeTree: rootRoute.addChildren([indexRoute, googleCallbackRoute]) })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
