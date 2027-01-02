import { CSSProperties, HTMLAttributes, ReactNode, useId } from 'react'
import { NextIcon } from '../icons'

/**
 * Grids for a page from 1024 px up, with named areas. `--side`, `--base` and `--tool`
 * are the shared sizes, so columns end at the same place on every page.
 */
export const LAYOUTS = {
  /** Home, a build in progress: the stage, two panels beside it, and a low dock. */
  hub: '"stage top" auto "stage side" minmax(0,1fr) "low end" var(--base) / minmax(0,1fr) var(--side)',
  /** Scenes, the viewer: a toolbar over the main region, and one column beside both. */
  tool: '"bar side" var(--tool) "main side" minmax(0,1fr) / minmax(0,1fr) var(--side)',
  /** Create: as `tool`, with a dock under both columns. */
  form: '"bar side" var(--tool) "main side" minmax(0,1fr) "low end" var(--action) / minmax(0,1fr) var(--side)',
  /** One main region and one column. */
  split: '"main side" minmax(0,1fr) / minmax(0,1fr) var(--side)',
  /** As `split`, with a low dock under the main region. */
  dock: '"main side" minmax(0,1fr) "low side" var(--base) / minmax(0,1fr) var(--side)',
  /** One region that fills the page. */
  whole: '"main" minmax(0,1fr) / minmax(0,1fr)',
}

/**
 * The work area of a page: regions docked edge to edge, divided by lines of 1 px.
 * It must be a direct child of the page, and its direct children are the regions.
 * Under 1024 px they stand under each other in the order of the code, and those
 * with `half` share a row from 640 px.
 */
export function Work({
  layout = 'split',
  template,
  rows,
  className = '',
  children,
}: {
  layout?: keyof typeof LAYOUTS
  /** An own `grid-template`, instead of a layout. */
  template?: string
  /** Heights of the rows under 1024 px, for example `minmax(300px,1fr)` to let the first one grow. */
  rows?: string
  className?: string
  children: ReactNode
}) {
  return (
    <div
      className={`work ${className}`}
      style={
        {
          '--work': template ?? LAYOUTS[layout],
          '--rows': rows ?? (layout === 'whole' ? 'minmax(min-content,1fr)' : undefined),
        } as CSSProperties
      }
    >
      {children}
    </div>
  )
}

interface RegionProps {
  /** The name of its place in the layout of `Work`. */
  area?: string
  /** From 640 to 1023 px it takes half the width, next to another one with `half`. */
  half?: boolean
}

function region({ area, half }: RegionProps, className: string) {
  return {
    className: `${half ? 'half' : ''} ${className}`,
    style: area ? ({ '--area': area } as CSSProperties) : undefined,
  }
}

/** A region without a heading or a background of its own, for example the stage. */
export function Region({ area, half, className = '', ...props }: RegionProps & HTMLAttributes<HTMLElement>) {
  return <section {...region({ area, half }, className)} {...props} />
}

/**
 * Several panels under each other in one place of the layout. It scrolls when they are
 * too high. Under 1024 px they are regions of their own, so `half` works for them.
 */
export function Column({ area = 'side', className = '', children }: { area?: string; className?: string; children: ReactNode }) {
  return (
    <div className={`column ${className}`} style={{ '--area': area } as CSSProperties}>
      {children}
    </div>
  )
}

/** A row of controls above a region. It wraps on phones instead of scrolling. */
export function Toolbar({ area = 'bar', half, className = '', ...props }: RegionProps & HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...region({ area, half }, `flex flex-wrap items-center gap-x-3 gap-y-2 bg-panel px-pad py-2 lg:flex-nowrap ${className}`)}
      {...props}
    />
  )
}

/**
 * The title of a panel, and at the right one link or a few small controls. The title
 * alone sets the height, so headings that stand side by side share a baseline.
 */
export function PanelHeading({
  children,
  action,
  level = 2,
  id,
  className = '',
}: {
  children: ReactNode
  action?: ReactNode
  level?: 2 | 3
  id?: string
  className?: string
}) {
  const Heading = `h${level}` as const
  return (
    <div className={`flex flex-wrap items-baseline justify-between gap-x-3 px-pad pb-2 pt-3.5 tight:pb-1.5 tight:pt-2.5 ${className}`}>
      {/* It wraps, and the action goes under it only when its longest word has no room. */}
      <Heading id={id} className="min-w-0 flex-1 basis-[min-content] break-words text-title">
        {children}
      </Heading>
      {action && <div className="ml-auto flex shrink-0 items-baseline gap-1 [&>*]:-my-3">{action}</div>}
    </div>
  )
}

interface PanelProps extends RegionProps {
  title?: ReactNode
  /** One link or a few small controls, on the baseline of the title. */
  action?: ReactNode
  /** The accessible name when there is no title. */
  label?: string
  /** From 1024 px the content scrolls under the title. */
  scroll?: boolean
  as?: 'section' | 'aside' | 'div'
  className?: string
  children?: ReactNode
}

/** A flat, docked region. Give the content `px-pad`, except for rows that reach the edges. */
export function Panel({ title, action, label, scroll, as: Element = 'section', area, half, className = '', children }: PanelProps) {
  const id = useId()
  return (
    <Element
      aria-labelledby={title ? id : undefined}
      aria-label={title ? undefined : label}
      {...region({ area, half }, `flex flex-col bg-panel ${className}`)}
    >
      {title && (
        <PanelHeading id={id} action={action}>
          {title}
        </PanelHeading>
      )}
      {scroll ? <div className="relative flex min-h-0 flex-1 flex-col lg:overflow-y-auto">{children}</div> : children}
    </Element>
  )
}

export type Fact = [label: string, value: ReactNode]

/** Names and values in rows. A row without a value is left out. */
export function FactRows({
  rows,
  fill = false,
  className = '',
}: {
  rows: (Fact | null | false)[]
  /** Share the height of the panel evenly, up to 48 px for a row, or 40 px in a short window. */
  fill?: boolean
  className?: string
}) {
  const shown = rows.filter((row): row is Fact => Boolean(row) && (row as Fact)[1] != null && (row as Fact)[1] !== '')
  return (
    <dl className={`px-pad pb-3 ${
        fill ? 'lg:grid lg:min-h-0 lg:flex-1 lg:auto-rows-[minmax(min-content,3rem)] lg:content-start lg:pb-2 short:auto-rows-[minmax(min-content,2.5rem)]' : ''
      } ${className}`}>
      {shown.map(([label, value], index) => (
        <div
          // An engine can name a setting of its own like one of the others.
          key={`${label} ${index}`}
          className="flex items-center justify-between gap-4 border-t py-1.5 first:border-t-0"
        >
          <dt className="shrink-0 text-ink-2">{label}</dt>
          <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** A setting as one row: its name, what is chosen, and a chevron. Opens a sheet. */
export function RowButton({
  label,
  value,
  onClick,
  disabled,
}: {
  label: string
  value: ReactNode
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-14 w-full items-center gap-3 border-t px-pad py-2 text-left transition-colors first:border-t-0 enabled:hover:bg-tint disabled:cursor-not-allowed disabled:opacity-50 focus-visible:-outline-offset-4"
    >
      <span className="min-w-0 flex-1">{label}</span>
      <span className="min-w-0 max-w-[55%] truncate text-right font-semibold">{value}</span>
      <NextIcon className="-mr-1.5 h-5 w-5 text-ink-3" />
    </button>
  )
}

/** How many photos there are, on a scale that shows how many work best. */
export function ScaleMeter({
  value,
  min = 3,
  best = [20, 60],
  max = 100,
  className = '',
}: {
  value: number
  min?: number
  best?: [number, number]
  max?: number
  className?: string
}) {
  const at = (count: number) => `${(Math.min(count, max) / max) * 100}%`
  return (
    <div
      role="img"
      aria-label={`${value} of at most ${max} photos. At least ${min}, and ${best[0]} to ${best[1]} works best.`}
      className={`w-full max-w-64 text-meta leading-4 text-ink-2 ${className}`}
    >
      <div className="relative h-3.5">
        <span className="absolute inset-x-0 bottom-px h-0.5 bg-strong opacity-60" />
        <span className="absolute bottom-0 h-1 bg-ink" style={{ left: at(best[0]), right: `calc(100% - ${at(best[1])})` }} />
        <span className="absolute bottom-0 h-1 w-0.5 bg-ink" style={{ left: at(min) }} />
        <svg
          viewBox="0 0 10 8"
          aria-hidden="true"
          className="absolute bottom-1.5 h-2 w-2.5 -translate-x-1/2 fill-ink transition-[left]"
          style={{ left: at(value) }}
        >
          <path d="M1.2.5h7.6L5 7.5z" stroke="var(--ink)" strokeLinejoin="round" />
        </svg>
      </div>
      <div className="relative mt-0.5 flex justify-between whitespace-nowrap">
        <span>{min}</span>
        <span className="absolute -translate-x-1/2" style={{ left: at((best[0] + best[1]) / 2) }}>
          {best[0]} to {best[1]} works best
        </span>
        <span>{max}</span>
      </div>
    </div>
  )
}
