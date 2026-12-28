import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { session } from './lib/storage'
import './index.css'

// It runs, so index.html may try again another time. Not at once: only the styles may be missing.
setTimeout(() => session.remove('scene-reconstructor.tries'), 30_000)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
