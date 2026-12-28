import { ReactNode } from 'react'
import Turntable, { TurntableProps } from '../stage/Turntable'

/** Says on the stage why there is no scene on it. It fills the region around it. */
export default function StageMessage({
  title,
  children,
  actions,
  alert = false,
  status = false,
  ...ring
}: {
  title: string
  children?: ReactNode
  actions?: ReactNode
  /** Something went wrong, so it is read out at once. */
  alert?: boolean
  /** It changes by itself, so it is read out. */
  status?: boolean
} & Pick<TurntableProps, 'photo' | 'marks' | 'state' | 'numbers'>) {
  return (
    // On the stage, small buttons need the brightest surface to be seen.
    <div className="stage-message flex min-h-0 flex-1 flex-col items-center justify-center bg-floor px-pad py-6 [--tint:var(--raise)]">
      <div className={`w-full max-w-2xl ${ring.photo ? 'aspect-[1.7/1] max-h-[46svh]' : 'aspect-[2.4/1] max-h-[36svh]'}`}>
        <Turntable className="!bg-none" {...ring} />
      </div>
      <div className="mt-3 w-full max-w-lg text-center">
        <div role={alert ? 'alert' : status ? 'status' : undefined}>
          <h2 className="text-head">{title}</h2>
          {children && <div className="mt-1.5 space-y-1 break-words [&_p]:text-balance">{children}</div>}
        </div>
        {actions && <div className="mt-5 flex flex-wrap justify-center gap-2 max-sm:[&>*]:flex-auto">{actions}</div>}
      </div>
    </div>
  )
}
