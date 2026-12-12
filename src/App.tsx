import { lazy, Suspense, useEffect, useMemo } from 'react'
import { createBrowserRouter, Navigate, Outlet, RouterProvider, ScrollRestoration, useLocation } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import { useAuth } from './auth/AuthProvider'
import { cacheKeyFor, idbStorage } from './lib/persist'
import { TabBar } from './components/TabBar'
import { OfflineBanner, UpdatePrompt } from './components/AppStatus'
import { PageSpinner } from './components/ui'
import { LoginScreen } from './screens/LoginScreen'
import { LibraryScreen } from './screens/LibraryScreen'
import { BookScreen } from './screens/BookScreen'
import { ReadingScreen } from './screens/ReadingScreen'
import { WishlistScreen } from './screens/WishlistScreen'
import { ExploreScreen } from './screens/ExploreScreen'
import { ProfileProvider } from './components/ProfileSheet'
import { CelebrationHost } from './components/Celebrate'
import { enableNavTransitions, isTabRoot, playLaunch } from './lib/motion'
import { NotFoundScreen, RouteErrorScreen } from './screens/ErrorScreens'
import { unlockAudio } from './lib/feedback'
import { useRememberScreens } from './lib/backLabel'

// Loaded on demand: the scanner brings ~1 MB of barcode-reading WebAssembly.
const ScanScreen = lazy(() => import('./screens/ScanScreen'))
const AddBookScreen = lazy(() => import('./screens/AddBookScreen'))
const WorkEditionsScreen = lazy(() => import('./screens/WorkEditionsScreen'))
const ManualEntryScreen = lazy(() => import('./screens/ManualEntryScreen'))
const DiscoverScreen = lazy(() => import('./screens/DiscoverScreen'))
const StatsScreen = lazy(() => import('./screens/StatsScreen'))
const ImportScreen = lazy(() => import('./screens/ImportScreen'))
// Brings the world map (d3-geo and a 100 KB atlas).
const WorldScreen = lazy(() => import('./screens/WorldScreen'))
const DnaScreen = lazy(() => import('./screens/DnaScreen'))
const AuthorScreen = lazy(() => import('./screens/AuthorScreen'))
const SeriesScreen = lazy(() => import('./screens/SeriesScreen'))
const TidyScreen = lazy(() => import('./screens/TidyScreen'))
const RestoreScreen = lazy(() => import('./screens/RestoreScreen'))
const ShelvesScreen = lazy(() => import('./screens/ShelvesScreen'))
const BookcaseScreen = lazy(() => import('./screens/ShelvesScreen').then((m) => ({ default: m.BookcaseScreen })))
const ArrangeShelfScreen = lazy(() => import('./screens/ShelvesScreen').then((m) => ({ default: m.ArrangeShelfScreen })))
const PickScreen = lazy(() => import('./screens/PickScreen'))
const LentScreen = lazy(() => import('./screens/LentScreen'))
const TagsScreen = lazy(() => import('./screens/TagsScreen'))
const TagScreen = lazy(() => import('./screens/TagsScreen').then((m) => ({ default: m.TagScreen })))

function SignedInLayout() {
  const { status } = useAuth()
  const location = useLocation()
  useRememberScreens()
  if (status === 'loading') return <SplashScreen />
  if (status === 'signedOut') return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return (
    <OfflineCache>
      <ProfileProvider>
        <ScrollRestoration />
        {/* Translucent strip behind the status bar, so content scrolls under it as on iOS. */}
        <div className="glass fixed inset-x-0 top-0 z-[45]" style={{ height: 'var(--safe-top)' }} aria-hidden="true" />
        <OfflineBanner />
        <UpdatePrompt />
        <Suspense fallback={<PageSpinner />}>
          <Outlet />
        </Suspense>
        {isTabRoot(location.pathname) && <TabBar />}
        <CelebrationHost />
      </ProfileProvider>
    </OfflineCache>
  )
}

/**
 * Keeps a copy of what you've viewed in IndexedDB, under your account only, so the
 * library opens offline. Search results aren't kept. Wiped on sign-out.
 */
function OfflineCache({ children }: { children: React.ReactNode }) {
  const { me } = useAuth()
  const queryClient = useQueryClient()
  const userId = me!.user.id
  const persister = useMemo(() => createAsyncStoragePersister({ storage: idbStorage, key: cacheKeyFor(userId), throttleTime: 2000 }), [userId])
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: 7 * 24 * 60 * 60 * 1000,
        buster: me!.appVersion,
        dehydrateOptions: { shouldDehydrateQuery: (q) => q.state.status === 'success' && q.meta?.persist !== false },
      }}
    >
      {children}
    </PersistQueryClientProvider>
  )
}

function SplashScreen() {
  return <div className="min-h-dvh bg-paper" aria-busy="true" />
}

function LoginRoute() {
  const { status } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <SplashScreen />
  if (status === 'signedIn') return <Navigate to={(location.state as { from?: string } | null)?.from ?? '/'} replace />
  return <LoginScreen />
}

const router = createBrowserRouter([
  { path: '/login', element: <LoginRoute />, errorElement: <RouteErrorScreen /> },
  {
    element: <SignedInLayout />,
    errorElement: <RouteErrorScreen />,
    children: [
      { path: '/', element: <LibraryScreen /> },
      { path: '/reading', element: <ReadingScreen /> },
      { path: '/wishlist', element: <WishlistScreen /> },
      { path: '/explore', element: <ExploreScreen /> },
      // Old addresses, from bookmarks and the home screen.
      { path: '/up-next', element: <Navigate to="/reading" replace /> },
      { path: '/settings', element: <Navigate to="/explore" replace /> },
      { path: '/scan', element: <ScanScreen /> },
      { path: '/book/:editionId', element: <BookScreen /> },
      { path: '/add', element: <AddBookScreen /> },
      { path: '/add/work/:workId', element: <WorkEditionsScreen /> },
      { path: '/add/manual', element: <ManualEntryScreen /> },
      { path: '/pick', element: <PickScreen /> },
      { path: '/discover', element: <DiscoverScreen /> },
      { path: '/stats', element: <StatsScreen /> },
      { path: '/world', element: <WorldScreen /> },
      { path: '/dna', element: <DnaScreen /> },
      { path: '/shelves', element: <ShelvesScreen /> },
      { path: '/author/:authorId', element: <AuthorScreen /> },
      { path: '/series/:editionId', element: <SeriesScreen /> },
      { path: '/tidy', element: <TidyScreen /> },
      { path: '/restore', element: <RestoreScreen /> },
      { path: '/shelves/bookcase/:bookcaseId', element: <BookcaseScreen /> },
      { path: '/shelves/shelf/:shelfId', element: <ArrangeShelfScreen /> },
      { path: '/tags', element: <TagsScreen /> },
      { path: '/tags/:name', element: <TagScreen /> },
      { path: '/import', element: <ImportScreen /> },
      { path: '/lent', element: <LentScreen /> },
      { path: '*', element: <NotFoundScreen /> },
    ],
  },
])

// Every move between screens animates (see lib/motion.ts).
enableNavTransitions(router)
playLaunch()

export function App() {
  // Unlock Web Audio on the first tap anywhere, so the scan chime can play later.
  useEffect(() => {
    const unlock = () => unlockAudio()
    window.addEventListener('pointerdown', unlock, { once: true })
    return () => window.removeEventListener('pointerdown', unlock)
  }, [])
  return <RouterProvider router={router} />
}
