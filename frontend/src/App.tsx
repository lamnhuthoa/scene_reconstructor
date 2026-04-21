import { Routes, Route } from 'react-router-dom'
import Layout from './components/Layout'
import BackendStartupGate from './components/BackendStartupGate'
import UploadPage from './pages/UploadPage'
import ProcessingPage from './pages/ProcessingPage'
import ViewerPage from './pages/ViewerPage'
import JobsPage from './pages/JobsPage'

function App() {
  return (
    <BackendStartupGate>
      <Layout>
        <Routes>
          <Route path="/" element={<UploadPage />} />
          <Route path="/jobs" element={<JobsPage />} />
          <Route path="/processing/:jobId" element={<ProcessingPage />} />
          <Route path="/view/:jobId" element={<ViewerPage />} />
        </Routes>
      </Layout>
    </BackendStartupGate>
  )
}

export default App
