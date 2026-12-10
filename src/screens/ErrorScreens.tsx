import { useNavigate, useRouteError } from 'react-router-dom'
import { Button, EmptyState } from '../components/ui'
import { BookOpenIcon } from '../components/icons'

export function NotFoundScreen() {
  const navigate = useNavigate()
  return (
    <main className="safe-top">
      <EmptyState icon={<BookOpenIcon />} title="This page is missing" message="It may have been moved or removed." action={<Button onClick={() => navigate('/')}>Go to your library</Button>} />
    </main>
  )
}

/** Shown if a screen crashes. The technical detail goes to the console, not the user. */
export function RouteErrorScreen() {
  const error = useRouteError()
  console.error(error)
  return (
    <main className="safe-top">
      <EmptyState
        icon={<BookOpenIcon />}
        title="Something went wrong"
        message="Folio hit a problem showing this page."
        action={<Button onClick={() => window.location.assign('/')}>Reload Folio</Button>}
      />
    </main>
  )
}
