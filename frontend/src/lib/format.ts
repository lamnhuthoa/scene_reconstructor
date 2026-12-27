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
