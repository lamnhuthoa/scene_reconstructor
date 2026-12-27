import { Link } from 'react-router-dom'
import { CamerasIcon, PhotosIcon, SplatsIcon } from '../components/icons'
import { SETUP_URL } from '../components/ServerNotice'
import { ButtonLink } from '../components/ui'
import { useBackend } from '../hooks/useBackend'

const STEPS = [
  {
    icon: PhotosIcon,
    title: 'Take photos',
    text: 'Walk around the subject and photograph it from many sides, so that neighbouring photos overlap.',
  },
  {
    icon: CamerasIcon,
    title: 'Find the cameras',
    text: 'COLMAP matches details between photos and works out where each one was taken.',
  },
  {
    icon: SplatsIcon,
    title: 'Train the scene',
    text: 'Millions of soft, coloured splats are adjusted until they look like your photos from every angle.',
  },
]

export default function HomePage() {
  const { state } = useBackend()
  const canUpload = state === 'ready'

  return (
    <div className="text-center">
      <h1 className="mx-auto max-w-3xl text-3xl font-semibold leading-tight sm:text-5xl sm:leading-tight">
        Turn your photos into 3D
      </h1>
      <p className="mx-auto mt-4 max-w-xl text-ink-soft sm:text-lg">
        Many photos of a place become a scene you can look around in. One photo of an object becomes a 3D model.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        {canUpload ? (
          <>
            <ButtonLink to="/upload" variant="primary">
              Upload photos
            </ButtonLink>
            <ButtonLink to="/demo">Explore the demo scene</ButtonLink>
          </>
        ) : (
          <>
            <ButtonLink to="/demo" variant="primary">
              Explore the demo scene
            </ButtonLink>
            <ButtonLink to="/upload">Upload photos</ButtonLink>
          </>
        )}
      </div>
      {state === 'offline' && (
        <p className="mx-auto mt-4 max-w-xl text-sm text-ink-soft">
          The demo runs here. To build from your own photos, use your own computer and graphics card:{' '}
          <a href={SETUP_URL} className="font-medium text-jade underline underline-offset-4">
            read the setup guide
          </a>
          .
        </p>
      )}

      <Link to="/demo" className="mx-auto mt-10 block max-w-2xl rounded-3xl">
        <img
          src={`${import.meta.env.BASE_URL}demo-scene/poster.webp`}
          width={1400}
          height={987}
          alt="Open the demo: a small pagoda on one stone pillar above a lotus pond"
          className="h-auto w-full"
        />
      </Link>

      <section aria-labelledby="how" className="mt-10 sm:mt-14">
        <h2 id="how" className="text-2xl font-semibold">
          How a scene is built
        </h2>
        <ol className="mx-auto mt-8 grid max-w-4xl gap-10 md:grid-cols-3 md:gap-8">
          {STEPS.map(({ icon: Icon, title, text }, index) => (
            <li key={title} className="mx-auto flex max-w-xs flex-col items-center">
              <Icon className="h-10 w-10 text-jade" />
              <h3 className="mt-4 font-semibold">
                {index + 1}. {title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">{text}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
