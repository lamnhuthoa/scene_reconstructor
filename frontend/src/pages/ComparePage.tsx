import { usePage } from '../components/shell/page'
import { EmptyState, Panel, Work } from '../components/ui'

export default function ComparePage() {
  usePage({ title: 'Compare', back: { to: '/jobs', label: 'Back to the scenes' } })
  return (
    <Work layout="whole">
      <Panel area="main" label="Compare">
        <EmptyState title="This page is being built" />
      </Panel>
    </Work>
  )
}
