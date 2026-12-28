import { ReactNode } from 'react'
import { Panel, TextLink } from '../ui'
import { CAMERAS } from './cameras'
import photos from './how-photos.webp'
import points from './how-points.webp'
import scene from './how-scene.webp'
import './home.css'

const picture = (src: string) => <img src={src} alt="" width={440} height={440} loading="lazy" />

const shape = (corners: number[][]) => `M${corners.map((corner) => corner.join(' ')).join('L')}z`

/** Drawn over the points, so that the lines stay sharp and follow the theme. */
function Cameras() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      {CAMERAS.map(([x, y, ...rest]) => {
        const corners = [0, 2, 4, 6].map((at) => rest.slice(at, at + 2))
        return (
          <g key={`${x} ${y}`}>
            <path className="how-side" d={corners.map((corner, i) => shape([[x, y], corner, corners[(i + 1) % 4]])).join('')} />
            <path className="how-photo" d={shape(corners)} />
          </g>
        )
      })}
    </svg>
  )
}

const STEPS: { title: string; text: string; surface: string; picture: ReactNode }[] = [
  {
    title: 'Take photos',
    text: 'Walk around it. Each photo overlaps the last by more than half.',
    surface: '',
    picture: picture(photos),
  },
  {
    title: 'Find cameras',
    text: 'COLMAP works out where each photo was taken.',
    surface: 'corner-lg bg-floor [--light:64%]',
    picture: (
      <>
        {picture(points)}
        <Cameras />
      </>
    ),
  },
  {
    title: 'Build in 3D',
    text: 'Coloured splats are adjusted until they match the photos.',
    surface: 'corner-lg bg-floor [--light:64%]',
    picture: picture(scene),
  },
]

/** The three steps in pictures. They show the demo scene, with the real places of the nine photos' cameras. */
export default function HowItWorks({ area = 'low', guide = false }: { area?: string; guide?: boolean }) {
  return (
    <Panel
      title="How a scene is built"
      area={area}
      action={
        guide && (
          <TextLink to="/computer" alone className="max-[359px]:hidden">
            What you need
          </TextLink>
        )
      }
    >
      <ol className="how flex-1 px-pad pb-5 pt-1 short:pb-4">
        {STEPS.map((step, index) => (
          <li key={step.title}>
            <div className={`how-picture ${step.surface}`}>{step.picture}</div>
            <div className="min-w-0">
              <h3 className="font-semibold">
                {index + 1}. {step.title}
              </h3>
              {/* All texts get the lines of the longest, so that the names stand on one line. */}
              <p className="mt-0.5 text-meta text-ink-2 lg:min-h-[4.5rem] lg:max-[1179px]:sr-only wide:min-h-9">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </Panel>
  )
}
