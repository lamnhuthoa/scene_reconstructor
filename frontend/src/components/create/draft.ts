import { useSyncExternalStore } from 'react'
import { uploadImages, UploadOptions } from '../../services/api'

/** From many photos comes a scene, from one photo a model. */
export type Mode = 'many' | 'one'

export interface Photo {
  id: number
  file: File
  /** An object URL. It is given back when the photo leaves the draft. */
  preview: string
}

interface Draft {
  photos: Record<Mode, Photo[]>
  /** What is being sent now. */
  sending: Mode | null
  /** The share of the bytes that was sent, from 0 to 1. */
  progress: number
  /** Why the last upload failed. */
  error: string | null
  /** It failed while another page was open, and nobody has read why yet. */
  missed: boolean
  /** The job that just started, until the page has opened it. */
  started: string | null
}

const EMPTY: Draft = { photos: { many: [], one: [] }, sending: null, progress: 0, error: null, missed: false, started: null }

/*
 * The draft lives outside the page, so that a look at the engines or at another scene loses
 * neither the photos nor an upload that is on its way. It ends with the tab.
 */
let draft = EMPTY
let nextId = 0
let upload: AbortController | null = null
/** The page with the photos. */
const listeners = new Set<() => void>()
/** The bars around every page, which only show how far the upload is, and when it failed. */
const onlookers = new Set<() => void>()

function update(change: Partial<Draft>) {
  draft = { ...draft, ...change }
  for (const listener of [...listeners, ...onlookers]) listener()
}

const subscribeTo = (group: Set<() => void>) => (listener: () => void) => {
  group.add(listener)
  return () => {
    group.delete(listener)
  }
}
const subscribe = subscribeTo(listeners)
const lookOn = subscribeTo(onlookers)

export function useDraft(): Draft {
  return useSyncExternalStore(subscribe, () => draft)
}

/** How much was sent, from 0 to 1, or null while nothing is on its way. `failed` until the page has said why. */
export function useUploadNews(): number | 'failed' | null {
  return useSyncExternalStore(lookOn, () => (draft.sending ? draft.progress : draft.missed ? 'failed' : null))
}

/** The page with the photos is open now, and it says why. */
export function readError() {
  if (draft.missed) update({ missed: false })
}

const newPhoto = (file: File): Photo => ({ id: nextId++, file, preview: URL.createObjectURL(file) })
const giveBack = (photos: Photo[]) => photos.forEach(({ preview }) => URL.revokeObjectURL(preview))
/** Browsers do not tell the folder, so this is as close as it gets. */
const sameFile = (file: File) => `${file.size} ${file.lastModified} ${file.name}`

function setPhotos(mode: Mode, photos: Photo[]) {
  // What went wrong was about the photos before.
  update({ photos: { ...draft.photos, [mode]: photos }, error: null, missed: false })
}

/** Adds photos behind the others, or replaces the one photo. Says how many were left out, and why. */
export function addPhotos(mode: Mode, files: File[], most: number): { twice: number; over: number } {
  if (mode === 'one') {
    if (files.length) {
      const old = draft.photos.one
      setPhotos('one', [newPhoto(files[0])])
      giveBack(old)
    }
    return { twice: 0, over: Math.max(0, files.length - 1) }
  }
  const known = new Set(draft.photos.many.map(({ file }) => sameFile(file)))
  const fresh = files.filter((file) => {
    const isNew = !known.has(sameFile(file))
    known.add(sameFile(file))
    return isNew
  })
  const kept = fresh.slice(0, Math.max(0, most - draft.photos.many.length))
  if (kept.length) setPhotos('many', [...draft.photos.many, ...kept.map(newPhoto)])
  return { twice: files.length - fresh.length, over: fresh.length - kept.length }
}

export function removePhoto(mode: Mode, id: number) {
  const photos = draft.photos[mode]
  setPhotos(mode, photos.filter((photo) => photo.id !== id))
  giveBack(photos.filter((photo) => photo.id === id))
}

/** Gives the files back too, so that this can be undone. */
export function removeAll(mode: Mode): File[] {
  const photos = draft.photos[mode]
  setPhotos(mode, [])
  giveBack(photos)
  return photos.map(({ file }) => file)
}

/** The first photo goes along when the other way to build has none yet. */
export function carryOver(to: Mode) {
  const [first] = draft.photos[to === 'one' ? 'many' : 'one']
  if (first && !draft.photos[to].length) setPhotos(to, [newPhoto(first.file)])
}

export function forgetDraft() {
  const { many, one } = draft.photos
  update(EMPTY)
  giveBack([...many, ...one])
}

function stay(event: BeforeUnloadEvent) {
  event.preventDefault()
}

/** The photos stay, so that the upload can be started again. */
export function stopUpload() {
  upload?.abort()
}

/** Sends the photos. Closing the tab would stop that, so the browser asks first. */
export async function sendPhotos(mode: Mode, options: UploadOptions) {
  if (draft.sending) return
  update({ sending: mode, progress: 0, error: null, missed: false })
  const { signal } = (upload = new AbortController())
  window.addEventListener('beforeunload', stay)
  try {
    const files = draft.photos[mode].map(({ file }) => file)
    const job = await uploadImages(files, options, (progress) => update({ progress }), signal)
    // Somebody who went to another page stays there. The job is in the bar at the top.
    if (listeners.size) update({ started: job.job_id })
    else forgetDraft()
  } catch (cause) {
    // Who stops it knows why it ended.
    const error = signal.aborted ? null : cause instanceof Error ? cause.message : 'The upload failed.'
    update({ sending: null, error, missed: error !== null && !listeners.size })
  } finally {
    window.removeEventListener('beforeunload', stay)
  }
}
