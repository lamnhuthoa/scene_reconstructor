import { Component, ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { AlertIcon } from '../icons'
import { Button, EmptyState, Region, Work } from '../ui'
import { usePage } from './page'

/** How browsers say that a part of the app could not be loaded. */
const MISSING = /module script|dynamically imported module|preload css/i

function Problem({ missing }: { missing: boolean }) {
  usePage({ title: 'Page not loaded' })
  return (
    <Work layout="whole">
      <Region area="main" className="flex">
        <EmptyState
          alert
          icon={AlertIcon}
          title={missing ? 'This page could not be loaded' : 'This page stopped working'}
          // A second try without this would get the same answer from the browser.
          actions={
            <Button variant="key" onClick={() => window.location.reload()}>
              Load it again
            </Button>
          }
        >
          <p>
            {missing
              ? 'The app was probably updated while it was open, or the connection was lost.'
              : 'Your scenes are safe. Load the page again to go on.'}
          </p>
        </EmptyState>
      </Region>
    </Work>
  )
}

class Guard extends Component<{ children: ReactNode }, { problem: unknown }> {
  state = { problem: null }

  static getDerivedStateFromError(problem: unknown) {
    return { problem: problem ?? 'unknown' }
  }

  render() {
    const { problem } = this.state
    return problem === null ? this.props.children : <Problem missing={MISSING.test(String(problem))} />
  }
}

/** Says what to do when a page fails, instead of leaving an empty window. Other pages still open. */
export default function PageGuard({ children }: { children: ReactNode }) {
  return <Guard key={useLocation().pathname}>{children}</Guard>
}
