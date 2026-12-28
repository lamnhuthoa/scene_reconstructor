import { CSSProperties, ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { useDesktop, useMedia, useWide } from '../../hooks/useMedia'
import { countOf } from '../../lib/format'
import { AlertIcon, CloseIcon, CreateIcon, DownIcon } from '../icons'
import Turntable from '../stage/Turntable'
import { Sheet } from '../ui'
import { Photo } from './draft'
import './create.css'

/** The round corner of the button is the one that touches nothing, as on every docked action. */
function RemoveButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button
      type="button"
      data-remove
      aria-label={`Remove ${name}`}
      title={`Remove ${name}`}
      onClick={onClick}
      className="group absolute right-0 top-0 flex h-11 w-11 justify-end outline-none lg:h-8 lg:w-8"
    >
      <span className="grid h-8 w-8 place-items-center bg-[rgb(8_24_20/0.66)] text-white transition-colors [border-radius:0_0_0_12px] group-hover:bg-[rgb(8_24_20/0.88)] group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:-outline-offset-[5px] group-focus-visible:outline-white">
        <CloseIcon strokeWidth={2} className="h-4 w-4" />
      </span>
    </button>
  )
}

interface PictureProps {
  photo: Photo
  onRemove?: () => void
  /** The server did not take it. */
  refused?: boolean
}

function PhotoPicture({ photo: { file, preview }, onRemove, refused }: PictureProps) {
  const [broken, setBroken] = useState(false)
  return (
    <>
      {broken ? (
        <span title={file.name} className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-1 text-center text-meta text-bad">
          <AlertIcon className="h-5 w-5" />
          Cannot be shown
        </span>
      ) : (
        <img
          src={preview}
          alt={file.name}
          title={file.name}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setBroken(true)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      {refused && (
        <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-bad-tint px-1 py-0.5 text-meta font-semibold text-bad">
          <AlertIcon strokeWidth={2} className="h-4 w-4 max-[359px]:hidden" />
          Refused
        </span>
      )}
      {onRemove && <RemoveButton name={file.name} onClick={onRemove} />}
    </>
  )
}

const TILE = 'corner relative overflow-hidden bg-well lg:corner-lg'

/** Keeps the keyboard in the sheet when the button that had the focus goes away with its photo. */
function useNextFocus(count: number) {
  const list = useRef<HTMLUListElement>(null)
  const next = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (next.current === null) return
    const buttons = list.current?.querySelectorAll<HTMLElement>('[data-remove]') ?? []
    buttons[Math.min(next.current, buttons.length - 1)]?.focus({ preventScroll: true })
    next.current = null
  }, [count])
  return { list, goTo: (index: number) => (next.current = index) }
}

interface SheetProps {
  photos: Photo[]
  /** The one that the server did not take. It stands first, where it is seen. */
  refused?: Photo
  onRemove: (id: number) => void
  /** Undefined when there is no room for more. */
  onAdd?: () => void
  /** While they are being sent. */
  disabled: boolean
  /** Under the words of the first tile, where there is room for it. */
  rules: string
}

/** All photos on a contact sheet that is always full: places without a photo stay as quiet wells. */
export function PhotoSheet({ photos: added, refused, onRemove, onAdd, disabled, rules }: SheetProps) {
  const photos = refused ? [refused, ...added.filter((photo) => photo !== refused)] : added
  const desktop = useDesktop()
  const wide = useWide()
  const low = useMedia('(max-height: 839px) and (min-width: 1200px)')
  const lowest = useMedia('(max-height: 659px)')
  const [all, setAll] = useState(false)
  const { list, goTo } = useNextFocus(photos.length)

  const columns = desktop || wide ? 5 : 4
  const rows = desktop ? (lowest ? 3 : low ? 4 : 5) : wide ? 3 : 2
  const places = columns * rows
  const first = onAdd ? 1 : 0
  const cells = photos.length + first
  // Only a computer scrolls inside the sheet. On a phone the page does, so the rest is one tap away.
  const more = !desktop && cells > places ? photos.length - (places - first - 1) : 0
  const shown = more ? photos.slice(0, places - first - 1) : photos
  const wells = desktop ? Math.max(places - cells, (columns - (cells % columns)) % columns) : Math.max(0, places - cells)

  /** Rows above what is shown now. */
  const [passed, setPassed] = useState(0)
  const allRows = Math.ceil((cells + wells) / columns)
  const scrolls = desktop && allRows > rows
  const below = scrolls ? Math.max(0, cells - (passed + rows) * columns) : 0

  // The column line stays where it is when a scroll bar takes room beside the photos.
  useLayoutEffect(() => {
    const { current } = list
    current?.style.setProperty('--scrollbar', `${current.offsetWidth - current.clientWidth}px`)
  }, [list, scrolls])

  useLayoutEffect(() => {
    if (refused && list.current) list.current.scrollTop = 0
  }, [list, refused])

  function measure(sheet: HTMLElement) {
    // A row more than what can be scrolled, so that each row and its gap are the same share.
    const step = (sheet.scrollHeight + 12) / allRows
    setPassed(Math.round(sheet.scrollTop / step))
  }

  return (
    <div className={`relative flex min-h-0 flex-1 flex-col p-pad lg:px-0 ${scrolls ? 'lg:pb-8' : ''}`}>
      <div className="photo-room min-h-0 flex-1">
        <ul
          ref={list}
          aria-label="Chosen photos"
          onScroll={desktop ? (event) => measure(event.currentTarget) : undefined}
          className="photo-sheet"
          style={{ '--cols': columns, '--rows': rows, '--shape': wide ? 4 / 3 : 1 } as CSSProperties}
        >
          {onAdd && (
            <li>
              <button
                type="button"
                title={rules}
                disabled={disabled}
                onClick={onAdd}
                className="corner absolute inset-0 flex w-full flex-col items-center justify-center bg-tint px-1.5 text-center font-semibold transition-colors enabled:hover:bg-tint-2 disabled:cursor-not-allowed disabled:text-ink-3 focus-visible:-outline-offset-4 max-sm:text-[length:min(0.8125rem,4vw)] max-sm:leading-tight lg:corner-lg"
              >
                <CreateIcon className="mb-1.5 h-[24px] w-[24px] max-sm:mb-1" />
                Add photos
              </button>
            </li>
          )}
          {shown.map((photo, index) => (
            <li key={photo.id} className={TILE}>
              <PhotoPicture
                photo={photo}
                refused={photo === refused}
                onRemove={
                  disabled
                    ? undefined
                    : () => {
                        goTo(index)
                        onRemove(photo.id)
                      }
                }
              />
            </li>
          ))}
          {more > 0 && (
            <li className="corner relative overflow-hidden bg-well">
              <img src={photos[shown.length].preview} alt="" className="absolute inset-0 h-full w-full object-cover" />
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => setAll(true)}
                className="corner absolute inset-0 bg-[rgb(8_24_20/0.66)] font-semibold text-white focus-visible:-outline-offset-4 focus-visible:outline-white"
              >
                {more} more
              </button>
            </li>
          )}
          {Array.from({ length: wells }, (_, index) => (
            // The first tile does the same for the keyboard.
            <li
              key={`well ${index}`}
              aria-hidden="true"
              onClick={disabled ? undefined : onAdd}
              className={`corner bg-well transition-colors lg:corner-lg ${onAdd && !disabled ? 'cursor-pointer hover:bg-tint' : ''}`}
            />
          ))}
        </ul>
      </div>
      {/* Only whole rows are seen, so nothing else would tell that there are more. */}
      {scrolls && (
        <button
          type="button"
          onClick={() => {
            const { current } = list
            current?.scrollBy({ top: below ? current.clientHeight : -current.scrollHeight, behavior: 'smooth' })
          }}
          className="corner-sm absolute bottom-0.5 left-1/2 flex h-7 -translate-x-1/2 items-center gap-1.5 px-3 text-meta font-semibold text-key transition-colors hover:bg-tint"
        >
          <DownIcon className={`h-4 w-4 ${below ? '' : 'rotate-180'}`} />
          {below ? `${countOf(below, 'more photo')} below` : 'Back to the first photo'}
        </button>
      )}
      <Sheet open={all && photos.length > 0} onClose={() => setAll(false)} title={countOf(photos.length, 'photo')} size="lg">
        <AllPhotos photos={photos} refused={refused} onRemove={onRemove} disabled={disabled} />
      </Sheet>
    </div>
  )
}

/** With names, because a finger cannot ask for the tip of a picture. */
function AllPhotos({ photos, refused, onRemove, disabled }: Pick<SheetProps, 'photos' | 'refused' | 'onRemove' | 'disabled'>) {
  const { list, goTo } = useNextFocus(photos.length)
  return (
    <ul ref={list} aria-label="All photos" className="grid grid-cols-3 gap-x-2 gap-y-3 p-pad sm:grid-cols-5">
      {photos.map((photo, index) => (
        <li key={photo.id}>
          <div className={`${TILE} aspect-square`}>
            <PhotoPicture
              photo={photo}
              refused={photo === refused}
              onRemove={
                disabled
                  ? undefined
                  : () => {
                      goTo(index)
                      onRemove(photo.id)
                    }
              }
            />
          </div>
          <p aria-hidden="true" className="mt-1 line-clamp-2 break-all text-meta text-ink-2">
            {photo.file.name}
          </p>
        </li>
      ))}
    </ul>
  )
}

/** Before the first photo: the whole tray is the button. */
export function EmptyTray({
  title,
  rules,
  picture,
  onAdd,
  takeFocus,
}: {
  title: string
  rules: string[]
  picture: ReactNode
  onAdd: () => void
  /** The button that had the focus went away with the last photo. */
  takeFocus: boolean
}) {
  const button = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (takeFocus && document.activeElement === document.body) button.current?.focus({ preventScroll: true })
  }, [takeFocus])

  return (
    <div className="flex min-h-0 flex-1 flex-col p-pad">
      <button
        ref={button}
        type="button"
        onClick={onAdd}
        className="corner-xl flex min-h-64 flex-1 flex-col items-center justify-center bg-tint px-pad py-6 text-center transition-colors hover:bg-tint-2 focus-visible:-outline-offset-4"
      >
        {picture}
        <span className="mt-7 flex items-center gap-2 text-name">
          <CreateIcon className="h-6 w-6" />
          {title}
        </span>
        {rules.map((rule) => (
          <span key={rule} className="mt-1 text-ink-2">
            {rule}
          </span>
        ))}
      </button>
    </div>
  )
}

/** The one photo stands on the turntable, where its model will be. */
export function OnePhoto({ photo }: { photo: Photo }) {
  const [broken, setBroken] = useState(false)
  return (
    <div className="relative min-h-80 flex-1 sm:min-h-[420px] lg:min-h-0" onErrorCapture={() => setBroken(true)}>
      <Turntable photo={photo.preview} alt={photo.file.name} className="absolute inset-0" />
      {broken && (
        <p role="alert" className="corner absolute left-pad top-pad flex items-center gap-2 bg-bad-tint px-3 py-2 text-bad">
          <AlertIcon />
          This photo cannot be shown. The file may be damaged.
        </p>
      )}
    </div>
  )
}
