import { plyProblem } from '../../lib/ply'
import type { SceneFormat } from '../stage/load'

/** A file that was opened from this device. */
export interface OpenedFile {
  name: string
  /** An object URL. Whoever opened the file gives it back. */
  url: string
  format: SceneFormat
  size: number
  splats: number | null
}

const FORMATS: SceneFormat[] = ['ply', 'splat', 'ksplat', 'glb']
/** A SPLAT file is a plain row of splats. */
const SPLAT_BYTES = 32
const TOO_SHORT = 'This file ends too early. It may not have been copied completely.'

/* The layout of a KSPLAT file, as in `SplatBuffer` of GaussianSplats3D. */
const KSPLAT = {
  header: 4096,
  section: 1024,
  /** By how strongly it is compressed. */
  splat: [44, 24, 24],
  harmonic: [4, 2, 1],
  /** Numbers for each splat, by the degree of the harmonics. */
  harmonics: [0, 9, 24, 45],
}

async function ksplatProblem(file: Blob): Promise<string | null> {
  const wrong = 'This is not a valid KSPLAT file.'
  if (file.size < KSPLAT.header) return wrong
  const head = new DataView(await file.slice(0, KSPLAT.header).arrayBuffer())
  const sections = head.getUint32(4, true)
  const level = head.getUint16(20, true)
  if (head.getUint8(0) !== 0 || head.getUint8(1) < 1 || level > 2 || sections === 0) return wrong
  let needed = KSPLAT.header + sections * KSPLAT.section
  if (file.size < needed) return TOO_SHORT
  const parts = new DataView(await file.slice(KSPLAT.header, needed).arrayBuffer())
  for (let at = 0; at < parts.byteLength; at += KSPLAT.section) {
    const [splats, buckets, bucketBytes, openBuckets] = [4, 12, 20, 36].map((place) =>
      place === 20 ? parts.getUint16(at + place, true) : parts.getUint32(at + place, true),
    )
    const harmonics = KSPLAT.harmonics[parts.getUint16(at + 40, true)]
    if (harmonics === undefined) return wrong
    needed += splats * (KSPLAT.splat[level] + KSPLAT.harmonic[level] * harmonics) + buckets * bucketBytes + openBuckets * 4
  }
  return file.size < needed ? TOO_SHORT : null
}

async function glbProblem(file: Blob): Promise<string | null> {
  const head = new DataView(await file.slice(0, 12).arrayBuffer())
  if (head.byteLength < 12 || head.getUint32(0, true) !== 0x46546c67) return 'This is not a valid GLB file.'
  return head.getUint32(8, true) > file.size ? TOO_SHORT : null
}

/** Says what is wrong with a file, or null when the viewer can try to draw it. */
async function problemOf(file: File, format: SceneFormat): Promise<string | null> {
  if (file.size === 0) return 'This file is empty.'
  if (format === 'ply') return plyProblem(file)
  if (format === 'glb') return glbProblem(file)
  if (format === 'splat') return file.size % SPLAT_BYTES ? 'This is not a valid SPLAT file, or it ends too early.' : null
  return ksplatProblem(file)
}

async function countSplats(file: File, format: SceneFormat): Promise<number | null> {
  if (format === 'splat') return file.size / SPLAT_BYTES
  if (format !== 'ply') return null
  return Number(/element\s+vertex\s+(\d+)/.exec(await file.slice(0, 16384).text())?.[1]) || null
}

/** Looks at a file before it is drawn, because the library waits for ever on some damaged ones. */
export async function openFile(file: File): Promise<OpenedFile | { problem: string }> {
  const format = FORMATS.find((ending) => file.name.toLowerCase().endsWith(`.${ending}`))
  if (!format) return { problem: `${file.name} is not a PLY, SPLAT, KSPLAT or GLB file.` }
  try {
    const problem = await problemOf(file, format)
    if (problem) return { problem: `${file.name}: ${problem}` }
    const splats = await countSplats(file, format)
    return { name: file.name, url: URL.createObjectURL(file), format, size: file.size, splats }
  } catch {
    // For example a folder, or a file that was moved since.
    return { problem: `${file.name} could not be read.` }
  }
}
