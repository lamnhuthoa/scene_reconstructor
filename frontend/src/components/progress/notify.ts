import { useEffect, useState, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError, getJobStatus } from '../../services/api'
import { backendUrl } from '../../services/backend'
import { isActive } from '../../lib/status'

const ASK_MS = 5000

/** Builds that somebody wants to hear about. Outside of the page, so that it goes on while they look around in the app. */
const waiting = new Map<string, { timer: ReturnType<typeof setInterval>; name: string }>()
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function forget(jobId: string) {
  clearInterval(waiting.get(jobId)?.timer)
  waiting.delete(jobId)
  changed()
}

/** Phones have the name but not the function: there only an installed app may notify. */
const canNotify = () => 'Notification' in window && window.isSecureContext && !window.matchMedia('(hover: none)').matches

function show(title: string, body: string, jobId: string, open: () => void) {
  try {
    const note = new Notification(title, { body, tag: jobId, icon: `${import.meta.env.BASE_URL}icons/icon-192.png` })
    note.onclick = () => {
      window.focus()
      open()
      note.close()
    }
  } catch {
    // This browser cannot do it after all. The page itself shows the result.
  }
}

function follow(jobId: string, name: string, go: (path: string) => void) {
  const server = backendUrl()
  const ask = async () => {
    // Disconnected, or connected to another computer.
    if (backendUrl() !== server) return forget(jobId)
    const status = await getJobStatus(jobId).then(
      (answer) => answer.status,
      (error) => {
        // Deleted. After any other error the build may still run.
        if (error instanceof ApiError && error.status === 404) forget(jobId)
      },
    )
    const name = waiting.get(jobId)?.name
    if (!status || isActive(status) || !name) return
    forget(jobId)
    if (status === 'ready') show(`${name} is ready`, 'Click to open the scene.', jobId, () => go(`/view/${jobId}`))
    if (status === 'failed') show(`${name} could not be built`, 'Click to see why.', jobId, () => go(`/processing/${jobId}`))
  }
  forget(jobId)
  waiting.set(jobId, { timer: setInterval(() => void ask(), ASK_MS), name })
  changed()
}

/** A notification of the browser when a build is over. The browser asks for the permission after the first press. */
export function useNotice(jobId: string, name: string) {
  const navigate = useNavigate()
  const on = useSyncExternalStore(subscribe, () => waiting.has(jobId))
  const [blocked, setBlocked] = useState(false)
  // The name can come after the press.
  useEffect(() => {
    const entry = waiting.get(jobId)
    if (entry) entry.name = name
  }, [jobId, name, on])
  return {
    offered: canNotify(),
    on,
    /** The browser said no, now or before. */
    blocked,
    toggle: async () => {
      if (on) return forget(jobId)
      const answer = await Notification.requestPermission()
      setBlocked(answer !== 'granted')
      if (answer === 'granted') follow(jobId, name, (path) => void navigate(path))
    },
  }
}
