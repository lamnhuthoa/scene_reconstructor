import { useBackend } from '../../hooks/useBackend'
import { countOf } from '../../lib/format'
import { SearchIcon } from '../icons'
import { engineName } from '../job'
import { Button, EmptyState } from '../ui'
import { Filters } from './library'

/** The filters hide everything. Says which ones, and takes them away. */
export default function NoMatch({
  filters: { query, engine, status, photos },
  count,
  onClear,
}: {
  filters: Filters
  /** How many scenes there are without filters. */
  count: number
  onClear: () => void
}) {
  const { health } = useBackend()
  const words = query.trim()
  const others = [
    engine && `built with ${engineName(engine, health)}`,
    status !== 'all' && 'with this status',
    photos && 'of one set of photos',
  ].filter(Boolean)
  return (
    <EmptyState
      icon={SearchIcon}
      title={words ? `No scene is called “${words}”` : 'No scene matches'}
      actions={
        <Button variant="dark" size="lg" onClick={onClear}>
          {others.length ? 'Clear all filters' : 'Clear the search'}
        </Button>
      }
    >
      <p>
        {others.length
          ? `You see only scenes ${others.join(', ')}. Your library has ${countOf(count, 'scene')} in all.`
          : `Your library has ${countOf(count, 'scene')}. Check the spelling, or clear the search.`}
      </p>
    </EmptyState>
  )
}
