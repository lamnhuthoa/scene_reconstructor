import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { Loading } from './components/ui'
import { BackendProvider } from './hooks/useBackend'
import HomePage from './pages/HomePage'
import JobsPage from './pages/JobsPage'
import NotFoundPage from './pages/NotFoundPage'
import ProcessingPage from './pages/ProcessingPage'
import UploadPage from './pages/UploadPage'

// The 3D code is large, so only the pages that draw a scene load it.
const DemoPage = lazy(() => import('./pages/DemoPage'))
const ViewerPage = lazy(() => import('./pages/ViewerPage'))

export default function App() {
  return (
    <BackendProvider>
      <Layout>
        <Suspense fallback={<Loading label="Opening the 3D viewer" />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/demo" element={<DemoPage />} />
            <Route path="/upload" element={<UploadPage />} />
            <Route path="/jobs" element={<JobsPage />} />
            <Route path="/processing/:jobId" element={<ProcessingPage />} />
            <Route path="/view/:jobId" element={<ViewerPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </Layout>
    </BackendProvider>
  )
}
