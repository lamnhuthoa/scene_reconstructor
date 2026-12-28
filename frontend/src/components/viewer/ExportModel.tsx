import { useEffect, useRef, useState } from 'react'
import { formatBytes } from '../../lib/format'
import { saveFile } from '../../lib/saveFile'
import type { Exporter } from '../stage/export'
import type { Work } from '../stage/export/parts'
import type { Solid } from '../stage/export/solid'
import { ExportFormat, fileNameOf, FORMATS } from '../stage/exporting'
import type { SceneStage } from '../stage/useSceneStage'
import { DownloadIcon } from '../icons'
import { Button, Dialog, DockedAction, Field, Input, OptionList } from '../ui'

const TALLEST = 10_000
/** From this many triangles on, AR on a phone takes long to open. */
const HEAVY = 300_000

const reason = (cause: unknown) => (cause instanceof Error && cause.message.endsWith('.') ? cause.message : 'This file could not be written. The model may be too large for the memory of this browser.')

/** What a printer needs to know about the shape. */
function Shape({ solid, height }: { solid: Solid | null; height: number | null }) {
  if (!solid) return <p className="text-ink-2">Checking whether the shape is closed.</p>
  const [width, depth, tall] = solid.size
  const mm = (value: number) => ((value * (height ?? 0)) / tall).toLocaleString('en-GB', { maximumFractionDigits: 1 })
  return (
    <>
      {height !== null && (
        <p className="font-medium">
          {mm(width)} x {mm(depth)} x {mm(tall)} mm
        </p>
      )}
      <p className="text-ink-2">
        {solid.open === 0
          ? 'The shape is closed all around, so it can be printed solid.'
          : `The shape has gaps: ${solid.open.toLocaleString('en-GB')} edges are open or doubled. Programs for printing can often repair this. Look at the layers before you print.`}
      </p>
    </>
  )
}

function ExportDialog({ stage, title, onClose }: { stage: SceneStage; title: string; onClose: () => void }) {
  const [format, setFormat] = useState<ExportFormat>('3mf')
  const [height, setHeight] = useState('100')
  const [solid, setSolid] = useState<Solid | null>(null)
  const [done, setDone] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState('')
  const exporter = useRef<Promise<Exporter> | null>(null)
  const life = useRef<AbortSignal | null>(null)
  const make = useRef(stage.exporter)

  const work = (signal: AbortSignal, tell: (share: number) => void): Work => ({
    pause: async (share) => {
      tell(share)
      await new Promise((resolve) => setTimeout(resolve))
      signal.throwIfAborted()
    },
  })

  // Closing the dialog ends the work.
  useEffect(() => {
    const end = new AbortController()
    life.current = end.signal
    const opened = make.current()
    exporter.current = opened
    opened
      .then((writer) => writer.solid(work(end.signal, () => undefined)))
      .then((shape) => !end.signal.aborted && setSolid(shape))
      .catch((cause) => !end.signal.aborted && setError(reason(cause)))
    return () => end.abort()
  }, [])

  const { name, print, ending } = FORMATS.find((one) => one.format === format)!
  const sized = format !== 'obj'
  const triangles = stage.model?.info.triangles ?? 0
  const millimetres = Number(height.trim().replace(',', '.'))
  const valid = height.trim() !== '' && millimetres > 0 && millimetres <= TALLEST

  async function write() {
    const signal = life.current
    if (!signal || !exporter.current) return
    setError(null)
    setSaved('')
    setDone(0)
    try {
      const writer = await exporter.current
      const file = await writer.write({ format, height: millimetres, name: fileNameOf(title) }, work(signal, setDone))
      signal.throwIfAborted()
      saveFile(file, fileNameOf(title) + ending)
      setSaved(`Saved ${fileNameOf(title)}${ending}, ${formatBytes(file.size)}.`)
    } catch (cause) {
      if (signal.aborted) return
      console.error('The model could not be exported:', cause)
      setError(reason(cause))
    }
    setDone(null)
  }

  const change = (next: () => void) => {
    setError(null)
    setSaved('')
    next()
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Export the model"
      description="It is written in this browser. Nothing is uploaded."
      footer={
        <p role="status" className="min-w-0 break-words text-meta text-ink-2 empty:hidden">
          {saved}
        </p>
      }
      action={
        <DockedAction place="dialog" busy={done !== null} progress={done ?? undefined} disabled={sized && !valid} error={error} onClick={() => void write()}>
          {done === null ? `Export ${name}` : `Writing ${name}`}
        </DockedAction>
      }
    >
      <OptionList<ExportFormat>
        label="Format"
        options={FORMATS.map(({ format: value, name: label, about }) => ({ value, title: label, description: about, disabled: done !== null }))}
        value={format}
        onChange={(next) => change(() => setFormat(next))}
      />
      <div className="grid gap-x-6 gap-y-3 border-t px-pad py-4 sm:grid-cols-[180px_1fr]">
        {sized ? (
          <>
            <Field label="Height in millimetres" error={!valid && `Between 0 and ${TALLEST.toLocaleString('en-GB')}.`}>
              {(props) => <Input {...props} inputMode="decimal" autoComplete="off" value={height} disabled={done !== null} onChange={(event) => change(() => setHeight(event.target.value))} />}
            </Field>
            <div className="self-center text-meta">
              {print ? <Shape solid={solid} height={valid ? millimetres : null} /> : (
                <p className="text-ink-2">
                  It stands this tall in the room.
                  {triangles > HEAVY && ` With ${triangles.toLocaleString('en-GB')} triangles the file is large, and a phone may be slow with it.`}
                </p>
              )}
            </div>
          </>
        ) : (
          <p className="text-meta text-ink-2 sm:col-span-2">It keeps its size, and the side that is up now stays up.</p>
        )}
      </div>
    </Dialog>
  )
}

/** Opens the choice of formats for the model on the stage. */
export default function ExportModel({ stage, title, className = '' }: { stage: SceneStage; title: string; className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={className}>
      <Button size="sm" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <DownloadIcon className="h-5 w-5" />
        Export
      </Button>
      {open && <ExportDialog stage={stage} title={title} onClose={() => setOpen(false)} />}
    </div>
  )
}
