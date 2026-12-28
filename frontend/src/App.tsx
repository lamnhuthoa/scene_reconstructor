import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import PageGuard from './components/shell/PageGuard'
import Shell from './components/shell/Shell'
import { Loading } from './components/ui'
import { BackendProvider } from './hooks/useBackend'
import { JobsProvider } from './hooks/useJobs'
import ComputerPage from './pages/ComputerPage'
import NotFoundPage from './pages/NotFoundPage'

// The 3D code is large, so only the pages that draw a scene load it.
const DemoPage = lazy(() => import('./pages/DemoPage'))
const ViewerPage = lazy(() => import('./pages/ViewerPage'))
const ComparePage = lazy(() => import('./pages/ComparePage'))
const EngineBuilderPage = lazy(() => import('./pages/EngineBuilderPage'))
const EnginesPage = lazy(() => import('./pages/EnginesPage'))
const HomePage = lazy(() => import('./pages/HomePage'))
const JobsPage = lazy(() => import('./pages/JobsPage'))
const ProcessingPage = lazy(() => import('./pages/ProcessingPage'))
const UploadPage = lazy(() => import('./pages/UploadPage'))
/** Every component in every state. Not part of the published app. */
const Gallery = import.meta.env.DEV ? lazy(() => import('./dev/Gallery')) : null

export default function App() {
  return (
    <BackendProvider>
      <JobsProvider>
        <Shell>
          <PageGuard>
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
          </PageGuard>
        </Shell>
      </JobsProvider>
    </BackendProvider>
  )
}
