import { usePage } from '../components/shell/page'
import Turntable from '../components/stage/Turntable'
import { ButtonLink, Region, Work } from '../components/ui'

export default function NotFoundPage() {
  usePage({ tab: 'Page not found', hint: 'The demo and your own 3D files open in the Viewer.' })
  return (
    <Work layout="whole">
      <Region area="main" className="flex flex-col items-center justify-center bg-floor px-pad py-8 low:py-4">
        <div className="aspect-[2.3/1] w-full max-w-2xl low:max-w-[276px]">
          <Turntable className="!bg-none" />
        </div>
        <div className="mt-4 text-center">
          <h1 className="text-head">There is no page at this address</h1>
          <p className="mt-1.5">It may be misspelled, or the page has moved.</p>
          <ButtonLink to="/" variant="key" className="mt-5">
            Go to Home
          </ButtonLink>
        </div>
      </Region>
    </Work>
  )
}
