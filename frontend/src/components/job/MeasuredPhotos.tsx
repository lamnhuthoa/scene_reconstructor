import { useEffect, useState } from 'react'
import { getPicture, getScore } from '../../services/api'
import { JobScore } from '../../types'
import { Dialog, Loading, Notice } from '../ui'

/** A build and what it is called beside the photos. */
export interface MeasuredBuild {
  /** The address of its `score.json`. */
  url: string
  label: string
}

/** A picture that only its owner may see, so it has to be asked for with the access key. */
function OwnPicture({ url, alt }: { url: string; alt: string }) {
  const [source, setSource] = useState<string | null>()
  useEffect(() => {
    let made = ''
    let gone = false
    getPicture(url).then(
      (blob) => {
        if (gone) return
        made = URL.createObjectURL(blob)
        setSource(made)
      },
      () => !gone && setSource(null),
    )
    return () => {
      gone = true
      if (made) URL.revokeObjectURL(made)
    }
  }, [url])
  if (source === null) return <p className="p-3 text-meta text-ink-2">It could not be loaded.</p>
  return source ? <img src={source} alt={alt} className="w-full" /> : <span className="block aspect-[3/2]" />
}

const folder = (url: string) => url.slice(0, url.lastIndexOf('/') + 1)
const decibels = (value: number) => value.toFixed(2)

/**
 * Each photo that was kept out of the training, and what the scenes show from the same place. Two
 * builds are only put together when they kept the same photos out.
 */
export function MeasuredPhotos({ builds, withPhotos, onClose }: { builds: MeasuredBuild[]; withPhotos: boolean; onClose: () => void }) {
  const [answer, setAnswer] = useState<{ urls: string; scores: JobScore[] | null }>()
  // As text, because the list is a new one each time.
  const urls = JSON.stringify(builds.map(({ url }) => url))
  useEffect(() => {
    let gone = false
    Promise.all((JSON.parse(urls) as string[]).map(getScore)).then(
      (scores) => !gone && setAnswer({ urls, scores }),
      () => !gone && setAnswer({ urls, scores: null }),
    )
    return () => {
      gone = true
    }
  }, [urls])

  // An answer belongs to the builds it was asked for.
  const scores = answer?.urls === urls ? answer.scores : undefined
  const first = scores?.[0].photos ?? []
  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      title={builds.length > 1 ? 'Photos they have not seen' : 'Photos it has not seen'}
      description={`${builds.length > 1 ? 'The engines did not get these photos. Both scenes are' : 'The engine did not get these photos. The scene is'} drawn from the same places, and higher numbers are closer to the photo.`}
    >
      {scores === null ? (
        <div className="px-pad py-4">
          <Notice>The pictures could not be loaded.</Notice>
        </div>
      ) : !scores ? (
        <Loading label="Loading the pictures" className="min-h-60" />
      ) : (
        <ul>
          {first.map((photo, index) => (
            <li
              key={photo.name}
              className={`grid gap-2 border-t px-pad py-4 first:border-t-0 ${
                builds.length + Number(withPhotos) > 2 ? 'grid-cols-2 sm:grid-cols-3' : withPhotos ? 'sm:grid-cols-2' : ''
              }`}
            >
              {withPhotos && (
                <figure className={builds.length > 1 ? 'max-sm:col-span-2' : ''}>
                  <div className="corner overflow-hidden bg-well">
                    <OwnPicture url={folder(builds[0].url) + photo.photo} alt={`Photo ${index + 1}`} />
                  </div>
                  <figcaption className="mt-1 font-semibold">Photo {index + 1}</figcaption>
                </figure>
              )}
              {scores.map(({ photos }, at) => {
                const drawn = photos[index]
                return (
                  <figure key={at} className="min-w-0">
                    <div className="corner overflow-hidden bg-well">
                      <img src={folder(builds[at].url) + drawn.scene} alt={`${builds[at].label} from the place of photo ${index + 1}`} loading="lazy" className="w-full" />
                    </div>
                    <figcaption className="mt-1">
                      <span className="block truncate font-semibold" title={builds[at].label}>
                        {builds[at].label}
                      </span>
                      <span className="block text-meta text-ink-2">
                        PSNR {decibels(drawn.psnr)}, SSIM {drawn.ssim.toFixed(3)}
                      </span>
                    </figcaption>
                  </figure>
                )
              })}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}
