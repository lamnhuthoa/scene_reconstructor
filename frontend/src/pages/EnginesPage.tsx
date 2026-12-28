import { usePage } from '../components/shell/page'
import { EmptyState, Panel, Work } from '../components/ui'

export default function EnginesPage() {
  usePage({ title: 'Engines' })
  return (
    <Work layout="whole">
      <Panel area="main" label="Engines">
        <EmptyState title="This page is being built" />
      </Panel>
    </Work>
  )
}
