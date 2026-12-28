import { BackendState } from '../../hooks/useBackend'
import { AlertIcon, CheckIcon, IconType, KeyIcon } from '../icons'
import { TickRing } from '../ui/status'

/** Each sign, and where its drawing begins and ends on the grid of 24. */
const SIGNS: Partial<Record<BackendState, { icon: IconType; look: string; from: number; to: number }>> = {
  ready: { icon: CheckIcon, look: 'text-good', from: 4.5, to: 19.5 },
  cannot_train: { icon: AlertIcon, look: 'text-bad', from: 2, to: 22 },
  locked: { icon: KeyIcon, look: 'text-ink-2', from: 3, to: 20 },
  local_only: { icon: KeyIcon, look: 'text-ink-2', from: 3, to: 20 },
  starting: { icon: TickRing, look: 'text-ink-2', from: 1, to: 23 },
  checking: { icon: TickRing, look: 'text-ink-2', from: 1, to: 23 },
}

/** A small sign for the state of the computer. Nothing when it is not connected. */
export default function ComputerSign({
  state,
  size = 16,
  edge,
}: {
  state: BackendState
  size?: number
  /** Which side of the drawing itself, not of its box, stands on the column line. */
  edge?: 'start' | 'end'
}) {
  const sign = SIGNS[state]
  if (!sign) return null
  const { icon: Icon, look, from, to } = sign
  return (
    <Icon
      strokeWidth={2.1}
      className={look}
      style={{
        width: size,
        height: size,
        marginLeft: edge === 'start' ? (-from / 24) * size : undefined,
        marginRight: edge === 'end' ? (-(24 - to) / 24) * size : undefined,
      }}
    />
  )
}
