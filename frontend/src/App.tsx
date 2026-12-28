import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import Shell from './components/shell/Shell'
import { Loading } from './components/ui'
import { BackendProvider } from './hooks/useBackend'
import { JobsProvider } from './hooks/useJobs'
import ComputerPage from './pages/ComputerPage'
import EnginesPage from './pages/EnginesPage'
import HomePage from './pages/HomePage'
import JobsPage from './pages/JobsPage'
import NotFoundPage from './pages/NotFoundPage'
import ProcessingPage from './pages/ProcessingPage'
import UploadPage from './pages/UploadPage'

// The 3D code is large, so only the pages that draw a scene load it.
const DemoPage = lazy(() => import('./pages/DemoPage'))
const ViewerPage = lazy(() => import('./pages/ViewerPage'))
const ComparePage = lazy(() => import('./pages/ComparePage'))
const EngineBuilderPage = lazy(() => import('./pages/EngineBuilderPage'))
/** Every component in every state. Not part of the published app. */
const Gallery = import.meta.env.DEV ? lazy(() => import('./dev/Gallery')) : null

export default function App() {
  return (
    <BackendProvider>
      <JobsProvider>
        <Shell>
          <Suspense fallback={<Loading label="Opening the page" />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/demo" element={<DemoPage />} />
              <Route path="/upload" element={<UploadPage />} />
              <Route path="/jobs" element={<JobsPage />} />
              <Route path="/engines" element={<EnginesPage />} />
              <Route path="/engines/new" element={<EngineBuilderPage />} />
              <Route path="/processing/:jobId" element={<ProcessingPage />} />
              <Route path="/view/:jobId" element={<ViewerPage />} />
              <Route path="/compare" element={<ComparePage />} />
              <Route path="/computer" element={<ComputerPage />} />
              {Gallery && <Route path="/__gallery" element={<Gallery />} />}
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </Shell>
      </JobsProvider>
    </BackendProvider>
  )
}
