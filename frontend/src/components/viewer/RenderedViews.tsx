import { useEffect, useState } from 'react'
import { countOf } from '../../lib/format'
import { BackIcon, NextIcon } from '../icons'
import { Button, ButtonLink, Dialog, Panel } from '../ui'

/** One whole row. The others are in the dialog. */
const ROW = 4

/** Pictures the engine drew from the places of the photos. */
export default function RenderedViews({ views }: { views: string[] }) {
  const [open, setOpen] = useState<number | null>(null)
  if (views.length === 0) return null
  return (
    <Panel
      title="Rendered views"
      action={
        views.length > ROW && (
          <Button variant="word" edge="end" aria-haspopup="dialog" onClick={() => setOpen(0)}>
            All {views.length}
          </Button>
        )
      }
    >
      <ul className="grid grid-cols-4 gap-2 px-pad pb-4">
        {views.slice(0, ROW).map((src, index) => (
          <li key={src}>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label={`Rendered view ${index + 1}`}
              onClick={() => setOpen(index)}
              className="corner block aspect-[4/3] w-full overflow-hidden bg-well"
            >
              <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
            </button>
          </li>
        ))}
      </ul>
      {open !== null && <ViewsDialog views={views} at={open} onMove={setOpen} />}
    </Panel>
  )
}

function ViewsDialog({ views, at, onMove }: { views: string[]; at: number; onMove: (at: number | null) => void }) {
  const go = (by: number) => onMove((at + by + views.length) % views.length)
  // On the document, because the focus can be anywhere in the dialog, or nowhere after a click on the picture.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // With Alt they are Back and Forward of the browser.
      if (event.altKey || event.ctrlKey || event.metaKey) return
      if (event.key === 'ArrowLeft') go(-1)
      if (event.key === 'ArrowRight') go(1)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  })
  return (
    <Dialog
      open
      onClose={() => onMove(null)}
      title="Rendered views"
      description="The scene as the engine draws it from the places of the photos."
      size="lg"
      footer={
        <div className="flex flex-wrap items-center gap-1">
          <Button variant="word" edge="start" disabled={views.length < 2} onClick={() => go(-1)}>
            <BackIcon />
            Previous
          </Button>
          <Button variant="word" disabled={views.length < 2} onClick={() => go(1)}>
            Next
            <NextIcon />
          </Button>
          <p aria-live="polite" className="mx-2 text-ink-2">
            {at + 1} of {countOf(views.length, 'view')}
          </p>
          <ButtonLink variant="word" href={views[at]} target="_blank" rel="noopener noreferrer">
            Open the picture
          </ButtonLink>
        </div>
      }
    >
      <div className="flex aspect-[3/2] max-h-[56vh] w-full items-center justify-center bg-well">
        <img src={views[at]} alt={`Rendered view ${at + 1}`} className="max-h-full max-w-full object-contain" />
      </div>
    </Dialog>
  )
}
