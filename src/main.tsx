import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import { App } from './App'
import { ApiError } from './api/client'
import { AuthProvider } from './auth/AuthProvider'
import { ToastProvider } from './components/Toast'

// Ask iOS not to evict the offline copy of your books under storage pressure.
void navigator.storage?.persist?.()

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Kept for a week so the offline copy stays useful (see lib/persist.ts).
      gcTime: 7 * 24 * 60 * 60 * 1000,
      retry: (failures, error) => !(error instanceof ApiError && (error.status === 0 || (error.status >= 400 && error.status < 500))) && failures < 2,
      refetchOnWindowFocus: true,
    },
    // Changes fail fast with a clear message when offline, rather than queueing
    // invisibly: D1 is the source of truth.
    mutations: { networkMode: 'always', retry: false },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
)
