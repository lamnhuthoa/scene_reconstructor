/**
 * Storage that never stops the app. A browser can block it, and then even reading it throws, and
 * it can be full. What could not be saved is kept until the page is closed.
 */
function safe(area: () => Storage) {
  const unsaved = new Map<string, string>()
  return {
    read(key: string): string | null {
      try {
        return unsaved.get(key) ?? area().getItem(key)
      } catch {
        return null
      }
    },
    write(key: string, value: string) {
      try {
        area().setItem(key, value)
        unsaved.delete(key)
      } catch {
        unsaved.set(key, value)
      }
    },
    remove(key: string) {
      unsaved.delete(key)
      try {
        area().removeItem(key)
      } catch {
        // Blocked, so nothing was saved.
      }
    },
  }
}

export const local = safe(() => window.localStorage)
/** Until the tab is closed. */
export const session = safe(() => window.sessionStorage)
