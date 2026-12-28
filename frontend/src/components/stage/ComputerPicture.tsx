import { IconType } from '../icons'
import { TickRing } from '../ui/status'
import Turntable from './Turntable'

/** A screen with a sign on it. Without one something is still going on. */
export function ComputerDrawing({ icon: Sign, className = '' }: { icon?: IconType; className?: string }) {
  return (
    <svg
      viewBox="0 0 240 184"
      preserveAspectRatio="xMidYMax meet"
      aria-hidden="true"
      className={className}
    >
      {/* Two planes with a fold between them, and a foot, as in the icon. */}
      <path d="M12 4h188a28 28 0 0 1 28 28v112H40a28 28 0 0 1-28-28z" fill="var(--ink)" />
      <path d="M200 4a28 28 0 0 1 28 28v112H60z" fill="var(--tick)" />
      <path d="M90 152h60l28 28H62z" fill="var(--tick)" />
      {Sign ? (
        <Sign x="84" y="38" width="72" height="72" className="text-panel" />
      ) : (
        <TickRing x="96" y="50" width="48" height="48" className="text-panel" />
      )}
    </svg>
  )
}

/** The computer on the turntable, with a sign on its screen. */
export default function ComputerPicture({ icon, className = '' }: { icon?: IconType; className?: string }) {
  return (
    <div aria-hidden="true" className={`relative mx-auto aspect-[5/3] ${className}`}>
      <div className="absolute inset-x-0 bottom-0 h-[56%]">
        <Turntable numbers={false} className="!bg-none" room="0 2% 4px" />
      </div>
      <ComputerDrawing icon={icon} className="absolute bottom-[21%] left-1/2 h-[74%] -translate-x-1/2" />
    </div>
  )
}
