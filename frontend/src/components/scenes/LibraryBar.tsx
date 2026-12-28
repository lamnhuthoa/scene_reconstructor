import { useRef } from 'react'
import { useBackend } from '../../hooks/useBackend'
import { useDesktop, useMedia, useWide } from '../../hooks/useMedia'
import { engineName } from '../job'
import { SearchField, Segmented, Select, Toolbar } from '../ui'
import { useWraps } from './hooks'
import { Filters, Group, Library } from './library'

const SELECT = 'min-w-0 flex-1 [&>select]:truncate [&>select]:lg:h-10'

/** Filter by status and by engine, search, and how many scenes are shown. */
export default function LibraryBar({
  library: { groups, engines },
  filters,
  count,
  onStatus,
  onEngine,
  onQuery,
}: {
  library: Library
  filters: Filters
  /** "7 scenes" */
  count: string
  onStatus: (status: Group) => void
  onEngine: (engine: string | null) => void
  onQuery: (query: string) => void
}) {
  const { health } = useBackend()
  const desktop = useDesktop()
  const wide = useWide()
  const words = useRef<HTMLDivElement>(null)
  const wraps = useWraps(words, groups.map(({ label, count: found }) => `${label} ${found}`).join())
  // Beside the inspector, and on a narrow phone, there is no room for all the words in one row.
  const small = !useMedia('(min-width: 1240px)')
  const folded = desktop ? small : wraps
  const { engine, status, query } = filters
  // Also an engine that a link asks for and that has no scenes.
  const options = engine && !engines.some(({ id }) => id === engine) ? [...engines, { id: engine, count: 0 }] : engines
  const choose = options.length > 1 || engine !== null
  return (
    <Toolbar className="justify-between">
      <div ref={words} className="contents">
        {!folded && (
          <Segmented
            label="Status"
            options={groups}
            value={status}
            onChange={onStatus}
            fit="content"
            className="max-lg:w-full lg:gap-x-1 xl:gap-x-2 lg:[&>*]:flex-none"
          />
        )}
      </div>
      <div className={`flex min-w-0 items-center gap-3 max-lg:w-full lg:flex-1 lg:justify-end ${folded ? 'max-sm:flex-wrap max-sm:gap-2' : ''}`}>
        <p role="status" className="shrink-0 text-ink-2 max-sm:sr-only lg:max-[1399px]:sr-only">
          {count}
        </p>
        {folded && (
          <Select aria-label="Status" value={status} onChange={(event) => onStatus(event.target.value as Group)} className={SELECT}>
            {groups.map(({ value, label, count: found }) => (
              <option key={value} value={value}>
                {label} {found}
              </option>
            ))}
          </Select>
        )}
        {choose && (
          <Select
            aria-label="Engine"
            value={engine ?? ''}
            onChange={(event) => onEngine(event.target.value || null)}
            className={`${SELECT} xl:max-w-40 wide:max-w-52`}
          >
            <option value="">Every engine</option>
            {options.map(({ id }) => (
              <option key={id} value={id}>
                {engineName(id, health)}
              </option>
            ))}
          </Select>
        )}
        <SearchField
          label="Search scenes"
          placeholder={wide || folded || !choose ? 'Search scenes' : 'Search'}
          value={query}
          onChange={onQuery}
          className={`min-w-0 flex-1 xl:max-w-52 wide:max-w-64 ${folded && choose ? 'max-sm:basis-full' : ''}`}
        />
      </div>
    </Toolbar>
  )
}
