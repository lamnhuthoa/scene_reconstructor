import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { session } from '../../lib/storage'
import { JobSummary } from '../../types'

/** The scene that was chosen last, for the way back from the viewer. */
const CHOSEN = 'scene-reconstructor.scene'

/**
 * The filters are in the address, so that the way back finds them. They count at once, before the
 * router is done, and what is typed is written a moment later: a browser limits how often it changes.
 */
export function useFilters() {
  const [params, setParams] = useSearchParams()
  const [draft, setDraft] = useState<{ search: string; wait: number } | null>(null)
  const address = params.toString()
  const written = useRef(address)

  // Another link was followed, or the way back.
  useEffect(() => {
    if (address === written.current) return
    written.current = address
    setDraft(null)
  }, [address])

  useEffect(() => {
    if (!draft || draft.search === written.current) return
    const write = () => {
      written.current = draft.search
      setParams(new URLSearchParams(draft.search), { replace: true })
    }
    if (!draft.wait) return write()
    const timer = setTimeout(write, draft.wait)
    return () => clearTimeout(timer)
  }, [draft, setParams])

  const now = new URLSearchParams(draft?.search ?? address)

  /** Without a value the filter is taken away. */
  function change(name: 'status' | 'q' | 'engine' | 'photos', value: string | null) {
    const next = new URLSearchParams(now)
    if (value) next.set(name, value)
    else next.delete(name)
    setDraft({ search: next.toString(), wait: name === 'q' ? 250 : 0 })
  }
  return { params: now, change, clear: () => setDraft({ search: '', wait: 0 }) }
}

/**
 * Which scene is in the inspector. When it goes away, the one that takes its place is next, and
 * another list begins at its start. `list` names what the list was filtered by.
 */
export function useChosen(shown: JobSummary[], list: string) {
  const [last, setLast] = useState(() => ({ id: session.read(CHOSEN), place: 0, list }))
  const found = shown.findIndex(({ job_id }) => job_id === last.id)
  const place = found >= 0 ? found : last.list === list ? Math.min(last.place, shown.length - 1) : 0
  const chosen: JobSummary | undefined = shown[place]
  // It stays the chosen one when others are added before it.
  if (chosen && (chosen.job_id !== last.id || place !== last.place || list !== last.list)) {
    setLast({ id: chosen.job_id, place, list })
  }

  function choose(job: JobSummary) {
    session.write(CHOSEN, job.job_id)
    setLast({ ...last, id: job.job_id })
  }
  return [chosen, choose] as const
}
