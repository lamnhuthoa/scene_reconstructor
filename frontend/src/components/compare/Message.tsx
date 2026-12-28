import { ReactNode } from 'react'
import { IconType } from '../icons'
import Turntable, { TurntableProps } from '../stage/Turntable'

/** What stands on a stage when there is nothing to draw: the turntable, and under it what is the matter. */
export default function Message({
  icon: Icon,
  iconClass = 'text-ink-2',
  title,
  children,
  actions,
  level = 2,
  alert = false,
  ...turntable
}: {
  icon?: IconType
  iconClass?: string
  title: string
  children?: ReactNode
  actions?: ReactNode
  level?: 1 | 2
  alert?: boolean
} & Pick<TurntableProps, 'photo' | 'marks' | 'state'>) {
  const Heading = `h${level}` as const
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col justify-center bg-floor [container-type:inline-size]">
      {/* An empty ring is as high as it needs to be, and stands with the words in the middle of the stage. */}
      <Turntable
        {...turntable}
        numbers={false}
        room={turntable.photo ? '28px 14cqw 8px' : '12px 14cqw 8px'}
        className={`min-h-[72px] !bg-none ${turntable.photo ? 'flex-1' : '!h-[calc(25cqw+20px)] max-h-60'}`}
      />
      <div role={alert ? 'alert' : undefined} className="px-pad pb-5 pt-3 short:pb-4">
        <Heading className="flex items-center justify-center gap-2 text-title">
          {Icon && <Icon className={`h-5 w-5 ${iconClass}`} />}
          {title}
        </Heading>
        {children && (
          // Two builds beside each other keep their pictures at one height, also with a shorter text.
          <div className={`mx-auto mt-1 max-w-md break-words text-center ${turntable.photo ? 'lg:min-h-10' : ''}`}>{children}</div>
        )}
        {actions && (
          // Small buttons need another surface to be seen on the stage. Not so a dialog of theirs.
          <div className="mt-3 flex flex-wrap justify-center gap-2 [&>a]:[--tint:var(--raise)] [&>button]:[--tint:var(--raise)] dark:[&>a]:[--tint:var(--panel)] dark:[&>button]:[--tint:var(--panel)]">
            {actions}
          </div>
        )}
      </div>
    </div>
  )
}
