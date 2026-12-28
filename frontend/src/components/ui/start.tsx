import { ReactNode, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import demoPicture from '../../assets/start-demo.webp'
import manyPicture from '../../assets/start-many.webp'
import onePicture from '../../assets/start-one.webp'
import { BackendState, useBackend } from '../../hooks/useBackend'
import { handOverFile, SCENE_FILES } from '../../lib/pickedFile'
import { ModelFileIcon, UnpluggedIcon } from '../icons'

const WHY_NOT: Partial<Record<BackendState, string>> = {
  checking: 'Looking for your computer',
  offline: 'Needs your computer',
  starting: 'Your computer is starting',
  locked: 'Needs the access key',
  local_only: 'Needs the access key',
  cannot_train: 'Your computer cannot build now',
}

const ROW =
  'flex h-full w-full items-center gap-3.5 bg-panel px-pad py-2 text-left transition-colors hover:bg-tint focus-visible:-outline-offset-4 lg:min-h-[72px] short:min-h-[60px] tight:min-h-[54px]'

function Row({ picture, title, text, blocked }: { picture: ReactNode; title: string; text: string; blocked?: boolean }) {
  return (
    <>
      <span className="grid h-12 w-16 shrink-0 corner place-items-center overflow-hidden bg-well lg:h-14 lg:w-[72px] short:h-11 short:w-14 tight:h-[38px] tight:w-12">
        {picture}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block text-meta text-ink-2">{text}</span>
      </span>
      {blocked && <UnpluggedIcon className="h-5 w-5 text-ink-3" />}
    </>
  )
}

const picture = (src: string) => <img src={src} alt="" width={144} height={112} className="h-full w-full object-cover" />

/**
 * The four ways to start. Rows on phones and in a column, two by two from 640 to 1023 px.
 * With `fill` they share the height of the region around them.
 */
export function StartRows({ fill = false, className = '' }: { fill?: boolean; className?: string }) {
  const { state, health } = useBackend()
  const navigate = useNavigate()
  const input = useRef<HTMLInputElement>(null)

  const engines = health?.engines
  const missing = 'Not installed on your computer'
  // Backends from before `engines` existed only build scenes.
  const canMany = !engines?.trainers || engines.trainers.some((engine) => engine.available)
  const canOne = engines?.object_engines?.some((engine) => engine.available) ?? false
  const why = WHY_NOT[state]
  const most = health?.limits?.max_images ?? 100
  const least = health?.limits?.min_images ?? 3
  // Nobody knows yet while the app is looking.
  const unplugged = Boolean(why) && state !== 'checking'

  const many = why ?? (state === 'ready' && !canMany ? missing : `A place or an object, ${least} to ${most} photos`)
  const one = why ?? (state === 'ready' && !canOne ? missing : 'A 3D model of one object')

  return (
    <ul
      className={`grid grid-cols-1 gap-px border-t bg-line sm:max-lg:grid-cols-2 ${fill ? 'min-h-0 flex-1 auto-rows-fr' : ''} ${className}`}
    >
      <li>
        <Link to="/upload" className={ROW}>
          <Row picture={picture(manyPicture)} title="Many photos" text={many} blocked={unplugged || many === missing} />
        </Link>
      </li>
      <li>
        <Link to="/upload?mode=one" className={ROW}>
          <Row picture={picture(onePicture)} title="One photo" text={one} blocked={unplugged || one === missing} />
        </Link>
      </li>
      <li>
        <button type="button" onClick={() => input.current?.click()} className={ROW}>
          <Row
            picture={<ModelFileIcon strokeWidth={1.4} className="h-7 w-7 text-ink-2" />}
            title="Open a 3D file"
            text="PLY, SPLAT, KSPLAT or GLB"
          />
        </button>
        <input
          ref={input}
          type="file"
          accept={SCENE_FILES}
          aria-label="Choose a 3D file"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            handOverFile(file)
            navigate('/demo')
          }}
        />
      </li>
      <li>
        <Link to="/demo" className={ROW}>
          <Row picture={picture(demoPicture)} title="Demo scene" text="A small pagoda above a lotus pond" />
        </Link>
      </li>
    </ul>
  )
}
