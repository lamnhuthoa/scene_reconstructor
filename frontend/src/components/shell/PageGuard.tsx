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

interface Props {
  path: string
  children: ReactNode
}

class Guard extends Component<Props, { problem: unknown }> {
  state: { problem: unknown } = { problem: null }

  static getDerivedStateFromError(problem: unknown) {
    return { problem: problem ?? 'unknown' }
  }

  componentDidUpdate(before: Props, { problem }: { problem: unknown }) {
    // The problem of the last page says nothing about this one.
    if (problem !== null && problem === this.state.problem && before.path !== this.props.path) this.setState({ problem: null })
  }

  render() {
    const { problem } = this.state
    return problem === null ? this.props.children : <Problem missing={MISSING.test(String(problem))} />
  }
}

/** Says what to do when a page fails, instead of leaving an empty window. Other pages still open. */
export default function PageGuard({ children }: { children: ReactNode }) {
  // Not as a key: the last page stays on screen until the next one is loaded.
  return <Guard path={useLocation().pathname}>{children}</Guard>
}
