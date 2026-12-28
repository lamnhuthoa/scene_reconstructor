export type ExportFormat = '3mf' | 'stl' | 'obj' | 'usdz'

interface FormatInfo {
  format: ExportFormat
  name: string
  about: string
  /** The end of the file name. */
  ending: string
  /** Only the shape, for a printer. */
  print: boolean
}

export const FORMATS: FormatInfo[] = [
  { format: '3mf', name: '3MF', about: 'For 3D printing. The shape alone, with its size in the file.', ending: '.3mf', print: true },
  { format: 'stl', name: 'STL', about: 'For 3D printing, also with older programs. The shape alone, in millimetres.', ending: '.stl', print: true },
  { format: 'obj', name: 'OBJ', about: 'For Blender and other 3D programs. With all textures, as a ZIP file.', ending: '_obj.zip', print: false },
  { format: 'usdz', name: 'USDZ', about: 'To place it in a room with an iPhone or iPad. With textures up to 2048 pixels.', ending: '.usdz', print: false },
]

/** A name that every system accepts, from the title of a scene or the name of a file. */
export function fileNameOf(title: string): string {
  const name = title
    .replace(/\.(glb|gltf)$/i, '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\w-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60)
  return name || 'model'
}
