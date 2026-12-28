import { Zip, ZipDeflate, ZipPassThrough } from 'three/examples/jsm/libs/fflate.module.js'

export interface ZipEntry {
  name: string
  /** Text in pieces, so that a large file never exists as a whole. */
  content: Uint8Array | (() => Iterable<string>)
}

/** Packs files one after another. `pause` comes after every piece. */
export async function zip(entries: ZipEntry[], type: string, pause: () => Promise<void>): Promise<Blob> {
  const pieces: Uint8Array<ArrayBuffer>[] = []
  let failed: Error | null = null
  const archive = new Zip((error, piece) => {
    if (error) failed = error
    else pieces.push(piece as Uint8Array<ArrayBuffer>)
  })
  const encoder = new TextEncoder()
  for (const { name, content } of entries) {
    if (content instanceof Uint8Array) {
      // Pictures are packed already.
      const file = new ZipPassThrough(name)
      archive.add(file)
      file.push(content, true)
    } else {
      const file = new ZipDeflate(name, { level: 3 })
      archive.add(file)
      for (const text of content()) {
        file.push(encoder.encode(text))
        await pause()
      }
      file.push(new Uint8Array(0), true)
    }
    if (failed) throw failed
    await pause()
  }
  archive.end()
  return new Blob(pieces, { type })
}

/** Joins what `line` gives for each number into larger pieces of text. */
export function* lines(count: number, line: (index: number) => string, most = 20_000): Generator<string> {
  for (let start = 0; start < count; start += most) {
    let text = ''
    for (let i = start; i < Math.min(count, start + most); i++) text += line(i)
    yield text
  }
}
