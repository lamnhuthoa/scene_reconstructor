import { usePage } from '../components/shell/page'
import { EmptyState, Panel, Work } from '../components/ui'

export default function EngineBuilderPage() {
  usePage({ title: 'Describe an engine', back: { to: '/engines', label: 'Back to the engines' } })
  return (
    <Work layout="whole">
      <Panel area="main" label="Describe an engine">
        <EmptyState title="This page is being built" />
      </Panel>
    </Work>
  )
}
