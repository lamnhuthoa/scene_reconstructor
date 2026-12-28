import { useMemo, useState } from 'react'
import AddEngine from '../components/engines/AddEngine'
import EngineList from '../components/engines/EngineList'
import { engineGroups, engineOf } from '../components/engines/list'
import { usePage } from '../components/shell/page'
import { Column, DockedAction, Panel, Work } from '../components/ui'
import { useBackend } from '../hooks/useBackend'
import { useJobs } from '../hooks/useJobs'

/** What can build here, and how to add a program of your own. Also useful without a computer. */
export default function EnginesPage() {
  const { state, health } = useBackend()
  const { jobs } = useJobs()
  const [added, setAdded] = useState<string[]>([])
  usePage({ title: 'Engines', hint: 'An engine is a program that builds in 3D on your computer.' })

  const groups = useMemo(() => engineGroups(health?.engines), [health])
  const used = useMemo(() => new Set((jobs ?? []).map(engineOf).filter((id) => id !== null)), [jobs])

  // A backend from before it named its engines says nothing about them.
  const shown = health?.engines || state === 'checking' ? state : 'offline'

  return (
    <Work template="var(--engines)" className="engines">
      <Panel area="main" label="Engines" scroll>
        <EngineList groups={groups} state={shown} added={added} used={used} />
      </Panel>
      <Column>
        <AddEngine onAdded={setAdded} />
      </Column>
      <DockedAction place="cell" area="end" to="/engines/new" facts="Answer a few questions and get its file">
        Describe an engine
      </DockedAction>
    </Work>
  )
}
