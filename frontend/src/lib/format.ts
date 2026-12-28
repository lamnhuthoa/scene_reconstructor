export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return 'Unknown'
  const units = ['B', 'KB', 'MB', 'GB']
  const power = Math.min(Math.floor(Math.log2(Math.max(bytes, 1)) / 10), units.length - 1)
  const value = bytes / 1024 ** power
  return `${power === 0 ? value : Number(value.toFixed(1))} ${units[power]}`
}

/** The first photo names the job; its file extension adds nothing. */
export function sceneName(filename: string | null): string {
  return filename?.replace(/\.(jpe?g|png|webp)$/i, '') || 'Untitled'
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null) return 'Unknown'
  const total = Math.round(seconds)
  if (total < 60) return `${total} s`
  const minutes = Math.floor(total / 60)
  if (minutes < 60) return `${minutes} min ${total % 60} s`
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

/** Time since a build was started, for a label that changes while it runs: "12 min". */
export function formatElapsed(since: string, now = Date.now()): string {
  // The clock of the server can be a little ahead of this one.
  const minutes = Math.floor(Math.max(0, now - new Date(since).getTime()) / 60_000)
  if (!Number.isFinite(minutes)) return ''
  if (minutes < 1) return 'under 1 min'
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''}`
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

function parts(iso: string, now: Date) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  // A day can have 23 or 25 hours.
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000)
  return {
    time: date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
    near: days === 0 ? 'Today' : days === 1 ? 'Yesterday' : null,
    day: date.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    }),
  }
}

/** "Today, 06:55", "Yesterday, 19:30", "26 Dec, 08:10", or with the year when it is another one. */
export function formatDate(iso: string, now = new Date()): string {
  const date = parts(iso, now)
  return date ? `${date.near ?? date.day}, ${date.time}` : ''
}

/** Inside a list of facts, where a comma would divide it: "today 06:55", "yesterday 19:30", "26 Dec". */
export function formatDateShort(iso: string, now = new Date()): string {
  const date = parts(iso, now)
  if (!date) return ''
  return date.near ? `${date.near.toLowerCase()} ${date.time}` : date.day
}

/** "1 photo", "67 photos". */
export function countOf(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString('en-GB')} ${count === 1 ? one : many}`
}
