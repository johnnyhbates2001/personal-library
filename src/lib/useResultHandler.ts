import { useNavigate } from 'react-router-dom'
import type { ResultOutcome } from '../components/BookResult'
import { useToast } from '../components/Toast'

/** Where to go after adding a book from search or manual entry. */
export function useResultHandler() {
  const navigate = useNavigate()
  const toast = useToast()
  return (outcome: ResultOutcome) => {
    if (outcome.kind === 'wishlist') {
      toast.show(`${outcome.title} added to your wishlist`)
      navigate('/wishlist')
    } else {
      if (outcome.kind === 'library') toast.show(`${outcome.title} added to your library`)
      navigate(`/book/${outcome.editionId}`)
    }
  }
}
