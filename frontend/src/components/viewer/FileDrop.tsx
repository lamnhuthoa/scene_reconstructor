import { useDropzone } from 'react-dropzone'
import { ModelFileIcon } from '../icons'

/** Takes a file that is dropped anywhere, and covers the window while one is dragged over it. */
export default function FileDrop({ onFile }: { onFile: (file: File) => void }) {
  // Every file is taken, so that the page can say what is wrong with one it cannot open.
  const zone = useDropzone({ onDrop: ([file]) => file && onFile(file), noClick: true, noKeyboard: true })
  return (
    // Always in the page, because a drop on something that was just added would get lost.
    <div
      {...zone.getRootProps({
        className: `fixed inset-0 z-40 p-pad ${zone.isDragGlobal ? '' : 'hidden'}`,
        style: { background: 'color-mix(in srgb, var(--desk) 82%, transparent)' },
      })}
    >
      <div className="corner-xl pointer-events-none flex h-full flex-col items-center justify-center gap-2 bg-key px-pad text-center text-on-key">
        <ModelFileIcon strokeWidth={1.2} className="mb-2 h-16 w-16" />
        <p className="text-head">Drop a 3D file here</p>
        <p>PLY, SPLAT, KSPLAT or GLB. It stays on this device.</p>
      </div>
    </div>
  )
}
