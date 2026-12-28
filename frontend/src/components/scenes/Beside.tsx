import { useBackend } from '../../hooks/useBackend'
import { useMedia } from '../../hooks/useMedia'
import { TipsPanel } from '../create/Tips'
import { CompareIcon, IconType, ModelFileIcon, ViewerIcon } from '../icons'
import { PagodaStage } from '../stage/Turntable'
import { Column, Panel, Region, StartRows } from '../ui'

/** Beside a library that shows nothing: the ways to a scene, and how to take its photos. */
export function StartColumn() {
  const { health } = useBackend()
  const guarded = health?.photo_guard ?? true
  const tablet = useMedia('(min-width: 640px) and (max-width: 1023px)')
  // In a low window both do not fit beside a page that does not scroll.
  const low = useMedia('(min-width: 1024px) and (max-height: 759px)')
  return (
    <Column>
      <Panel title="Start" className="flex-1">
        <StartRows fill />
      </Panel>
      {!low && <TipsPanel mode="many" title={tablet ? 'Many photos for a scene' : 'Photos that work well'} guarded={guarded} />}
      {/* Two halves, because one alone leaves the other side of the page empty. */}
      {tablet && <TipsPanel mode="one" title="One photo for a model" guarded={guarded} />}
    </Column>
  )
}

const PARTS: { icon: IconType; title: string; text: string }[] = [
  { icon: ViewerIcon, title: 'Splat scene', text: 'To look around in, here or in other viewers.' },
  { icon: ModelFileIcon, title: 'GLB model', text: 'For Blender, Three.js and 3D printing programs.' },
  { icon: CompareIcon, title: 'Compare', text: 'The same photos built by two engines, side by side.' },
]

/** Beside the question for a computer: what a scene looks like, with the demo as the example. */
export function ExampleColumn() {
  return (
    <Column>
      <Region aria-label="Demo scene" className="relative min-h-[260px] flex-1">
        <PagodaStage numbers={false} room="64px 28px 20px">
          <div className="absolute inset-x-pad top-3.5">
            <h2 className="text-title">Demo scene</h2>
            <p className="text-meta text-ink">Drawn by code, not built from photos</p>
          </div>
        </PagodaStage>
      </Region>
      <Panel title="What you get from your photos">
        <ul className="flex flex-col pb-1">
          {PARTS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex min-h-[72px] items-center gap-3.5 border-t px-pad py-2 short:min-h-14 short:py-1">
              <Icon className="h-6 w-6" />
              <p className="min-w-0 text-meta text-ink-2">
                <span className="block text-base font-semibold text-ink">{title}</span>
                {text}
              </p>
            </li>
          ))}
        </ul>
      </Panel>
    </Column>
  )
}

/** Under a short library: how to take the photos for the next scene. */
export function NextPhotos({ guarded }: { guarded: boolean }) {
  return (
    <>
      <Column area="many">
        <TipsPanel mode="many" title="Many photos for a scene" guarded={guarded} />
      </Column>
      <Column area="one">
        <TipsPanel mode="one" title="One photo for a model" guarded={guarded} />
      </Column>
    </>
  )
}
