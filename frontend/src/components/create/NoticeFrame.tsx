import { ReactNode } from 'react'
import { IconType } from '../icons'
import ComputerPicture from '../stage/ComputerPicture'

/** The same frame for every state: the computer with a sign on its screen, what is the matter, and the way on. */
export default function NoticeFrame({
  icon,
  title,
  text,
  status = false,
  children,
}: {
  icon?: IconType
  title: string
  text?: ReactNode
  /** It changes by itself, so it is read out. */
  status?: boolean
  children?: ReactNode
}) {
  return (
    // On the stage, fields and small buttons need another surface to be seen, and small words more contrast.
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center bg-floor px-pad py-8 [--tint:var(--raise)] [--well:var(--raise)] dark:[--ink-2:var(--ink)] dark:[--tint:var(--panel)] dark:[--well:var(--panel)] lg:py-5 low:py-4">
      <ComputerPicture icon={icon} className="h-[160px] [--well:var(--stage)] dark:[--well:var(--panel)] sm:h-56 lg:h-72 short:h-48 low:h-28" />
      <div role={status ? 'status' : undefined} className="mt-5 max-w-lg text-center">
        <h2 className="text-head">{title}</h2>
        {text && <p className="mt-1.5 break-words">{text}</p>}
      </div>
      {children && <div className="mt-5 flex w-full max-w-sm flex-col gap-3">{children}</div>}
    </div>
  )
}
