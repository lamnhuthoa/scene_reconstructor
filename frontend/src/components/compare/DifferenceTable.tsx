import { useMemo, useState } from 'react'
import { useBackend } from '../../hooks/useBackend'
import { useJobs } from '../../hooks/useJobs'
import { JobResult } from '../../types'
import { getFileUrl } from '../../services/api'
import { SwapIcon } from '../icons'
import { buildLabel, engineIsYours, engineName, engineOf, MeasuredPhotos, sharesCameras } from '../job'
import { Button, Tag } from '../ui'
import { Cell, comparisonRows, Row } from './rows'
import { Curve, Letter } from './sides'

/** The values stand on both sides of their name, under the scene that they belong to. */
export default function DifferenceTable({
  a,
  b,
  curves,
  onSwap,
}: {
  a: JobResult
  b: JobResult
  curves: Record<string, Curve | null>
  onSwap: () => void
}) {
  const { health, canManage } = useBackend()
  const { jobs } = useJobs()
  const [looking, setLooking] = useState(false)
  const scores = [a, b].map(({ files }) => files?.score)
  const measured = sharesCameras(a, b) && scores.every((url) => typeof url === 'string')
  const rows = useMemo(() => comparisonRows(a, b, { health, jobs, curves }), [a, b, health, jobs, curves])

  // The quality is only worth saying where the engine is the same.
  const ofEngine = [a, b].map((job) => engineName(engineOf(job) ?? '', health))
  const names = ofEngine[0] === ofEngine[1] ? [a, b].map((job) => buildLabel(job, health) || 'Scene') : ofEngine
  return (
    <div className="px-pad pb-3 short:pb-1.5">
      <table className="w-full table-fixed border-collapse">
        <caption className="sr-only">Both scenes in numbers</caption>
        <colgroup>
          <col />
          <col className="w-[84px] sm:w-[150px] xl:w-40" />
          <col />
        </colgroup>
        <thead>
          <tr className="h-11 [&>*]:pt-1.5">
            <Heading job={a} letter="A" />
            <td className="px-0 pb-0 text-center">
              <Button variant="word" size="sm" onClick={onSwap} title="Swap the two sides">
                <SwapIcon className="h-4 w-4" />
                Swap
              </Button>
            </td>
            <Heading job={b} letter="B" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Line key={row.name} row={row} />
          ))}
        </tbody>
      </table>
      {measured && (
        <p className="border-t pt-1.5 text-center">
          <Button variant="word" aria-haspopup="dialog" onClick={() => setLooking(true)}>
            See the photos they have not seen
          </Button>
        </p>
      )}
      {looking && measured && (
        <MeasuredPhotos
          builds={[a, b].map((_, index) => ({ url: getFileUrl(scores[index] as string), label: `${'AB'[index]} ${names[index]}` }))}
          withPhotos={canManage}
          onClose={() => setLooking(false)}
        />
      )}
    </div>
  )
}

function Heading({ job, letter }: { job: JobResult; letter: Letter }) {
  const { health } = useBackend()
  const id = engineOf(job)
  const name = id ? engineName(id, health) : 'Unknown engine'
  return (
    <th scope="col" className="px-1.5 pb-1 align-middle font-normal sm:px-2 sm:pb-0 xl:px-3">
      {/* The letters stand next to the middle on both sides, on phones above the name. A tag that has no room wraps out of sight. */}
      <span
        className={`flex gap-x-2 gap-y-1 max-sm:flex-col sm:h-[22px] sm:flex-wrap sm:items-center sm:overflow-hidden ${
          letter === 'A' ? 'max-sm:items-end max-sm:text-right sm:flex-row-reverse' : 'max-sm:items-start max-sm:text-left'
        }`}
      >
        <Tag>{letter}</Tag>
        <span
          title={name}
          className="min-w-0 max-w-full break-words text-title max-sm:text-base max-sm:font-semibold sm:max-w-[calc(100%-34px)] sm:truncate"
        >
          {name}
        </span>
        {engineIsYours(id, health) && <Tag className="max-sm:hidden">Yours</Tag>}
      </span>
    </th>
  )
}

function Line({ row: { name, a, b, differs, amounts } }: { row: Row }) {
  const most = Math.max(...(amounts ?? [1]))
  return (
    <tr className="border-t">
      <Value cell={a} differs={differs} share={amounts && amounts[0] / most} side="A" />
      <th scope="row" className="px-1 py-1 text-center text-meta font-normal text-ink-2">
        {name}
        {differs && <span className="sr-only">, different</span>}
      </th>
      <Value cell={b} differs={differs} share={amounts && amounts[1] / most} side="B" />
    </tr>
  )
}

function Value({ cell, differs, share, side }: { cell: Cell; differs: boolean; share?: number; side: Letter }) {
  const look = cell.empty ? 'text-ink-3' : differs ? 'font-semibold' : 'text-ink-2'
  return (
    <td className={`relative h-[30px] px-1.5 py-1 leading-5 max-sm:text-meta max-sm:leading-5 sm:px-2 xl:px-3 short:h-[26px] short:py-0.5 ${side === 'A' ? 'text-right' : ''} ${look}`}>
      {share !== undefined && (
        // As long as its share of the larger amount, measured from the middle.
        <span
          aria-hidden="true"
          className={`absolute inset-y-1 bg-tint-2 short:inset-y-0.5 ${side === 'A' ? 'right-0 [border-radius:3px_0_0_10px]' : 'left-0 [border-radius:0_10px_3px_0]'}`}
          style={{ width: `${Math.max(share * 100, 1)}%` }}
        />
      )}
      <span className="relative break-words">{cell.node ?? cell.text}</span>
    </td>
  )
}
