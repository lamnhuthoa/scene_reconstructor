import { useEffect, useState } from 'react'
import { Standing } from './turntable'

/** A picture of a scene without its background, kept in this browser. */
export interface Snapshot extends Omit<Standing, 'url'> {
  key: string
  picture: Blob
  savedAt: number
}

/** Where snapshots are kept. */
export interface SnapshotStore {
  get(key: string): Promise<Snapshot | undefined>
  put(snapshot: Snapshot): Promise<void>
  remove(key: string): Promise<void>
  /** Every key, the oldest first. */
  keys(): Promise<string[]>
}

/** How many are kept. */
export const SNAPSHOT_LIMIT = 40
/** The longest side of a picture, in pixels. */
export const SNAPSHOT_SIZE = 640

const DATABASE = 'scene-reconstructor'
const PICTURES = 'snapshots'

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

let database: Promise<IDBDatabase> | null = null

function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    // Missing in some private windows. The caller treats that like an empty store.
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () =>
      request.result.createObjectStore(PICTURES, { keyPath: 'key' }).createIndex('savedAt', 'savedAt')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  database.catch(() => (database = null))
  return database
}

async function pictures(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  return (await openDatabase()).transaction(PICTURES, mode).objectStore(PICTURES)
}

const browserStore: SnapshotStore = {
  get: async (key) => done<Snapshot | undefined>((await pictures('readonly')).get(key)),
  put: async (snapshot) => void (await done((await pictures('readwrite')).put(snapshot))),
  remove: async (key) => void (await done((await pictures('readwrite')).delete(key))),
  keys: async () => (await done((await pictures('readonly')).index('savedAt').getAllKeys())) as string[],
}

const listeners = new Set<(key: string) => void>()

/** Keeps a picture and forgets the oldest ones. A full or missing store is not an error. */
export async function saveSnapshot(snapshot: Snapshot, store = browserStore): Promise<void> {
  try {
    await store.put(snapshot)
    const keys = await store.keys()
    for (const key of keys.slice(0, Math.max(0, keys.length - SNAPSHOT_LIMIT))) await store.remove(key)
    listeners.forEach((listener) => listener(snapshot.key))
  } catch {
    // The picture is an extra.
  }
}

/** Call this when a scene was deleted. */
export async function removeSnapshot(key: string, store = browserStore): Promise<void> {
  await store.remove(key).catch(() => undefined)
}

/** The picture kept for a scene. `undefined` while it is looked up, null when there is none. */
export function useSnapshot(key: string | null | undefined, store = browserStore): Standing | null | undefined {
  const [found, setFound] = useState<{ key: string; picture: Standing | null } | null>(null)

  useEffect(() => {
    if (!key) return
    let active = true
    let url: string | null = null
    const read = async () => {
      const snapshot = await store.get(key).catch(() => undefined)
      if (!active) return
      const old = url
      url = snapshot ? URL.createObjectURL(snapshot.picture) : null
      if (snapshot && url) {
        const { width, height, floor, foot } = snapshot
        setFound({ key, picture: { url, width, height, floor, foot } })
      } else {
        setFound({ key, picture: null })
      }
      if (old) URL.revokeObjectURL(old)
    }
    const onSave = (saved: string) => {
      if (saved === key) void read()
    }
    void read()
    listeners.add(onSave)
    return () => {
      active = false
      listeners.delete(onSave)
      if (url) URL.revokeObjectURL(url)
      setFound(null)
    }
  }, [key, store])

  if (!key) return null
  return found?.key === key ? found.picture : undefined
}
