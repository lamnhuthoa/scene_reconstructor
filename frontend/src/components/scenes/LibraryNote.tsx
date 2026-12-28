import { ReactNode } from 'react'

/** One line above the scenes, from edge to edge: what is special about this list, and the way on. */
export default function LibraryNote({
  sign,
  children,
  actions,
  bad = false,
}: {
  sign: ReactNode
  children: ReactNode
  actions: ReactNode
  /** Something went wrong. Read out at once. */
  bad?: boolean
}) {
  return (
    <div
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-pad py-2 sm:flex-nowrap ${bad ? 'bg-bad-tint [--tint-2:var(--panel)] [--tint:var(--raise)]' : ''}`}
    >
      {sign}
      <div role={bad ? 'alert' : undefined} className="min-w-0 flex-1 break-words">
        {children}
      </div>
      <div className="flex shrink-0 items-center gap-1 max-sm:w-full max-sm:gap-2">{actions}</div>
    </div>
  )
}
