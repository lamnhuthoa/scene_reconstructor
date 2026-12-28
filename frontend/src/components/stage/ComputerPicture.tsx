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
      className={`[&_*]:[vector-effect:non-scaling-stroke] ${className}`}
    >
      <g fill="var(--raise)" stroke="var(--tick)" strokeWidth="1.5" strokeLinejoin="round">
        <ellipse cx="120" cy="172" rx="46" ry="9" />
        <path d="M106 142h28l4 30h-36z" />
        <path d="M16 4h200a12 12 0 0 1 12 12v124a4 4 0 0 1-4 4H24a12 12 0 0 1-12-12V8a4 4 0 0 1 4-4z" />
      </g>
      <path d="M24 14h184a10 10 0 0 1 10 10v108a2 2 0 0 1-2 2H32a10 10 0 0 1-10-10V16a2 2 0 0 1 2-2z" fill="var(--well)" />
      {Sign ? (
        <Sign x="84" y="38" width="72" height="72" className="text-ink-2" />
      ) : (
        <TickRing x="96" y="50" width="48" height="48" className="text-ink-2" />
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
