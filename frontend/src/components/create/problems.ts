import { FileRejection } from 'react-dropzone'
import { countOf, formatBytes } from '../../lib/format'
import { UploadLimits } from '../../types'
import { Mode, Photo } from './draft'

const isHeic = ({ name, type }: File) => /\.(heic|heif)$/i.test(name) || /hei[cf]/i.test(type)

type Reason = 'heic' | 'large' | 'empty' | 'type'

function reasonOf({ file, errors }: FileRejection): Reason {
  const codes = errors.map(({ code }) => code)
  if (isHeic(file)) return 'heic'
  if (codes.includes('file-invalid-type')) return 'type'
  return codes.includes('file-too-small') ? 'empty' : 'large'
}

/** The photo that the server did not take. Its message then begins with the name of the file. */
export function refusedPhoto(error: string | null, photos: Photo[]): Photo | undefined {
  return photos.find(({ file: { name } }) => error?.startsWith(`${name}: `) || error?.startsWith(`${name} `))
}

/** What was left out of the files somebody chose, one sentence for each reason. */
export function describeProblems(
  rejections: FileRejection[],
  { twice, over }: { twice: number; over: number },
  mode: Mode,
  limits: UploadLimits,
): string[] {
  const most = formatBytes(limits.max_image_bytes)
  const reasons: Record<Reason, [one: string, many: string]> = {
    heic: ['is a HEIC photo. Save it as JPG first.', 'HEIC photos were left out. Save them as JPG first.'],
    type: ['is not a JPG, PNG or WebP photo.', 'files were left out. They are not JPG, PNG or WebP photos.'],
    large: [`is larger than ${most}.`, `photos were left out. They are larger than ${most}.`],
    empty: ['is an empty file.', 'empty files were left out.'],
  }
  const lines: string[] = []
  for (const reason of Object.keys(reasons) as Reason[]) {
    const files = rejections.filter((rejection) => reasonOf(rejection) === reason)
    if (files.length) {
      const [one, many] = reasons[reason]
      lines.push(files.length === 1 ? `${files[0].file.name} ${one}` : `${files.length} ${many}`)
    }
  }
  if (twice) lines.push(`${countOf(twice, 'photo was', 'photos were')} here already.`)
  if (over) {
    lines.push(
      mode === 'one'
        ? 'Only the first photo was kept.'
        : `${countOf(over, 'photo was', 'photos were')} left out. One scene takes ${limits.max_images} at most.`,
    )
  }
  return lines
}
