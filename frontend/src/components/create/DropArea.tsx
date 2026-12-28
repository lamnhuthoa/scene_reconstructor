import { DropzoneState } from 'react-dropzone'
import { Mode } from './draft'
import Prints from './Prints'

/**
 * Covers the whole window while files are dragged over it. It is always in the page, because a
 * drop on something that was just added would get lost.
 */
export default function DropArea({ zone, mode, rules }: { zone: DropzoneState; mode: Mode; rules: string }) {
  return (
    <div
      {...zone.getRootProps({
        className: `fixed inset-0 z-40 bg-panel p-pad ${zone.isDragGlobal ? '' : 'hidden'}`,
        // A pointer only moves when nothing is dragged. So the end of the drag was missed, and this tells the zone.
        onPointerMove: () => document.dispatchEvent(new Event('dragend')),
      })}
    >
      {/* The pointer never enters a part of it, so leaving the window is noticed. */}
      <div className="corner-xl pointer-events-none flex h-full flex-col items-center justify-center bg-tint px-pad text-center">
        <Prints mode={mode} className="mx-auto sm:scale-125" />
        <p className="mt-16 text-display">{mode === 'one' ? 'Drop the photo here' : 'Drop your photos here'}</p>
        <p className="mt-1.5 text-ink-2">{rules}</p>
      </div>
    </div>
  )
}
