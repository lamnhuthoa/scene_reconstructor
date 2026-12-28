import { useEffect, useMemo, useState } from 'react'
import AddEngine from '../components/engines/AddEngine'
import EngineList from '../components/engines/EngineList'
import { engineGroups } from '../components/engines/list'
import { engineOf } from '../components/job/facts'
import { usePage } from '../components/shell/page'
import { Column, DockedAction, Panel, Work } from '../components/ui'
import { useBackend } from '../hooks/useBackend'
import { useJobs } from '../hooks/useJobs'

/** After this time the page shows what it has. */
const LONGEST_WAIT_MS = 1000

/** What can build here, and how to add a program of your own. Also useful without a computer. */
export default function EnginesPage() {
  const { state, health, canManage } = useBackend()
  const { jobs, error } = useJobs()
  const [added, setAdded] = useState<string[]>([])
  usePage({ title: 'Engines', hint: 'An engine is a program that builds in 3D on your computer.' })

  const groups = useMemo(() => engineGroups(health?.engines), [health])
  const used = useMemo(() => new Set((jobs ?? []).map(engineOf).filter((id) => id !== null)), [jobs])

  // Own engines and "Show its scenes" would push everything down when they come later than the rest.
  const [late, setLate] = useState(false)
  const waiting = !late && (state === 'checking' || (canManage && !jobs && !error))
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), LONGEST_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])

  // A backend from before it named its engines says nothing about them.
  const shown = health?.engines || state === 'checking' ? state : 'offline'

  return (
    <Work template="var(--engines)" className="engines">
      <Panel area="main" label="Engines" scroll className={waiting ? 'invisible' : ''}>
        <EngineList groups={groups} state={shown} added={added} used={used} />
      </Panel>
      <Column className={waiting ? 'invisible' : ''}>
        <AddEngine onAdded={setAdded} />
      </Column>
      <DockedAction place="cell" area="end" to="/engines/new" facts="Answer a few questions and get its file">
        Describe an engine
      </DockedAction>
    </Work>
  )
}
