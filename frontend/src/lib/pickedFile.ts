/** The 3D files the viewer opens. */
export const SCENE_FILES = '.ply,.splat,.ksplat,.glb'

let picked: File | null = null

/** Keep a file that was chosen on one page until the viewer opens. It never leaves this device. */
export function handOverFile(file: File) {
  picked = file
}

/** The file chosen on the page before, once. */
export function takePickedFile(): File | null {
  const file = picked
  picked = null
  return file
}
