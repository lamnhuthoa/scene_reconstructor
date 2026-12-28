import { CamerasIcon, IconType, LightIcon, OverlapIcon, PhotoIcon, ShieldIcon, WalkIcon } from '../icons'
import { Panel, Region } from '../ui'
import { Mode } from './draft'

interface Tip {
  icon: IconType
  title: string
  text: string
}

const REFUSED: Tip = { icon: ShieldIcon, title: 'Refused', text: 'Photos with nudity or sexual content.' }

/** Without a check for nudity on that computer, the last place has one more tip about the photos. */
function tipsFor(mode: Mode, guarded: boolean): Tip[] {
  if (mode === 'one') {
    return [
      { icon: PhotoIcon, title: 'One object', text: 'Fully inside the photo. The back is guessed.' },
      { icon: LightIcon, title: 'Even light', text: 'In front of a plain background.' },
      { icon: CamerasIcon, title: 'Level camera', text: 'A photo from above gives a leaning shape.' },
      guarded ? REFUSED : { icon: WalkIcon, title: 'Its best side', text: 'Show the side that says most about it.' },
    ]
  }
  return [
    { icon: WalkIcon, title: 'Walk around it', text: 'Take 20 to 60 sharp photos from many sides.' },
    { icon: OverlapIcon, title: 'Overlap', text: 'Each photo covers over half of the last.' },
    { icon: LightIcon, title: 'Same light', text: 'Avoid glass, mirrors and things that move.' },
    guarded ? REFUSED : { icon: CamerasIcon, title: 'Same camera', text: 'Keep the zoom, and hold it still.' },
  ]
}

const HEADING: Record<Mode, string> = {
  many: 'Photos that work well',
  one: 'A photo that works well',
}

/** Four tips next to each other in the low dock. On phones they stand under each other. */
export function TipsDock({ mode, guarded }: { mode: Mode; guarded: boolean }) {
  return (
    <Region area="low" aria-labelledby="tips" className="flex flex-col justify-center bg-panel px-pad py-4 lg:py-3">
      <h2 id="tips" className="mb-3 text-title lg:sr-only">
        {HEADING[mode]}
      </h2>
      <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-x-4 xl:gap-x-5">
        {tipsFor(mode, guarded).map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex gap-3">
            <Icon className="h-6 w-6 lg:max-xl:hidden" />
            <p className="min-w-0 text-meta text-ink-2">
              <span className="mb-0.5 block text-base font-semibold text-ink">{title}</span>
              {text}
            </p>
          </li>
        ))}
      </ul>
    </Region>
  )
}

/** The same tips in the column at the side, while there is nothing to set yet. */
export function TipsPanel({ mode, guarded, title }: { mode: Mode; guarded: boolean; title: string }) {
  return (
    <Panel title={title} half className="flex-1">
      <ul className="flex flex-1 flex-col pb-1">
        {tipsFor(mode, guarded).map(({ icon: Icon, title: name, text }) => (
          // Never lower than its text, which takes three lines at 400% zoom.
          <li key={name} className="flex flex-1 items-center gap-3.5 border-t px-pad py-2 short:py-1">
            <Icon className="h-6 w-6" />
            <p className="min-w-0 text-meta text-ink-2">
              <span className="block text-base font-semibold text-ink">{name}</span>
              {text}
            </p>
          </li>
        ))}
      </ul>
    </Panel>
  )
}
