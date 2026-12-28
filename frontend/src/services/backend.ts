import { local } from '../lib/storage'

/**
 * Where the backend is.
 *
 * Normally that is fixed: VITE_API_URL, or the host of this page. A published
 * copy without a backend can use the one on the visitor's own computer. Only a
 * port can be chosen, never a host, so nobody can be talked into sending their
 * photos somewhere else.
 */
const FIXED = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '')
const PORT_STORAGE = 'scene-reconstructor.local-port'
export const DEFAULT_PORT = 8002

export function isPort(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 65535
}

/** Whether this copy of the app may look for a backend on the visitor's computer. */
export function canUseOwnComputer(): boolean {
  return !FIXED && !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
}

export function getLocalPort(): number | null {
  if (!canUseOwnComputer()) return null
  const port = Number(local.read(PORT_STORAGE))
  return isPort(port) ? port : null
}

export function setLocalPort(port: number | null) {
  if (port === null) local.remove(PORT_STORAGE)
  else local.write(PORT_STORAGE, String(port))
}

export function localUrl(port: number): string {
  return `http://127.0.0.1:${port}`
}

/** Start of every backend address, without a slash at the end. */
export function backendUrl(): string {
  const port = getLocalPort()
  return port === null ? FIXED : localUrl(port)
}

export type LocalCheck = 'ok' | 'not_allowed' | 'no_answer'

/** Look for a backend on this computer, and tell why it cannot be used. */
export async function checkLocal(port: number): Promise<LocalCheck> {
  const url = `${localUrl(port)}/health`
  try {
    const response = await fetch(url, { cache: 'no-store' })
    const body = (await response.json()) as { access?: unknown }
    return typeof body.access === 'string' ? 'ok' : 'no_answer'
  } catch {
    // The browser hides why it failed. A request whose answer we may not read
    // still succeeds when a server is there but does not list this website.
    try {
      await fetch(url, { cache: 'no-store', mode: 'no-cors' })
      return 'not_allowed'
    } catch {
      return 'no_answer'
    }
  }
}
