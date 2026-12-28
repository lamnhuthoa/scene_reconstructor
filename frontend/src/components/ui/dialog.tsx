import { CSSProperties, ReactNode, useEffect, useId, useLayoutEffect, useRef } from 'react'
import { CloseIcon } from '../icons'
import { DockedAction, IconButton } from './button'
import { ErrorNote } from './notes'
import { TickRing } from './status'

const WIDTHS = { sm: '420px', md: '560px', lg: '800px' }

interface DialogProps {
  open: boolean
  /** Called for Escape, the close button and a click beside the dialog. */
  onClose: () => void
  title: string
  description?: ReactNode
  /** Give rows that reach the edges as they are, and other content `px-pad`. */
  children?: ReactNode
  /** The main action, a DockedAction with `place="dialog"`. Always visible in the bottom corner. */
  action?: ReactNode
  /** Something smaller before the action, for example a `word` button. */
  footer?: ReactNode
  size?: keyof typeof WIDTHS
  /** For a question that needs an answer. It has no close button. */
  alert?: boolean
}

/** In the middle of the window, or a sheet from the bottom on phones. The focus goes back when it closes. */
export function Dialog({ open, ...props }: DialogProps) {
  // Only an open dialog is in the page, so its content starts fresh every time.
  return open ? <OpenDialog {...props} /> : null
}

function OpenDialog({
  onClose,
  title,
  description,
  children,
  action,
  footer,
  size = 'md',
  alert = false,
}: Omit<DialogProps, 'open'>) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const pressedBeside = useRef(false)
  const leaving = useRef(false)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useLayoutEffect(() => {
    const element = dialog.current
    leaving.current = false
    element?.showModal()
    return () => {
      leaving.current = true
      // Closing before React removes it gives the focus back to where it was.
      element?.close()
      setTimeout(() => {
        // That place can be gone, for example the button of something that was deleted.
        if (document.activeElement === document.body) document.getElementById('content')?.focus({ preventScroll: true })
      })
    }
  }, [])

  return (
    <dialog
      ref={dialog}
      role={alert ? 'alertdialog' : undefined}
      aria-labelledby={id}
      aria-describedby={description ? `${id}d` : undefined}
      className="dialog"
      style={{ '--dialog': WIDTHS[size] } as CSSProperties}
      // Dialogs inside this one, and the file chooser of an input, send this event too.
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        close.current()
      }}
      // After several times Escape a browser closes it without asking.
      onClose={(event) => {
        if (event.target !== event.currentTarget || event.currentTarget.open || leaving.current) return
        close.current()
        // The page may want it to stay, for example while something is being deleted.
        setTimeout(() => {
          if (dialog.current && !dialog.current.open) dialog.current.showModal()
        })
      }}
      // A drag that starts inside and ends outside is not a click beside it.
      onPointerDown={(event) => {
        pressedBeside.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && pressedBeside.current) close.current()
      }}
    >
      <div className={`flex items-start gap-3 px-pad pt-4 ${children ? 'pb-3' : 'pb-5'}`}>
        <div className="min-w-0 flex-1">
          <h2 id={id} tabIndex={-1} className="break-words text-name outline-none">
            {title}
          </h2>
          {description && (
            <div id={`${id}d`} className="mt-1.5 space-y-2 break-words text-ink-2">
              {description}
            </div>
          )}
        </div>
        {!alert && <IconButton label="Close" icon={CloseIcon} edge="end" onClick={onClose} className="-my-2 lg:-my-1" />}
      </div>
      {children && <div className="relative min-h-0 flex-1 overflow-y-auto border-t">{children}</div>}
      {(footer || action) && (
        <div className={`flex flex-col sm:flex-row sm:items-stretch ${children || footer ? 'border-t' : ''}`}>
          {footer && <div className="flex flex-wrap items-center gap-2 px-pad py-2.5">{footer}</div>}
          {action}
        </div>
      )}
    </dialog>
  )
}

/** Settings that apply at once, so it only needs "Done". */
export function Sheet({ children, ...props }: Omit<DialogProps, 'action' | 'footer' | 'alert'>) {
  return (
    <Dialog
      {...props}
      action={
        <DockedAction place="dialog" variant="dark" onClick={props.onClose}>
          Done
        </DockedAction>
      }
    >
      {children}
    </Dialog>
  )
}

const ANSWER =
  'flex min-h-16 items-center justify-center gap-2 px-3 py-2 text-center text-title transition-colors focus-visible:-outline-offset-4 aria-disabled:cursor-progress sm:min-h-14'

/** Asks before something that cannot be undone. While `busy`, the page ignores `onClose`, so that it stays open. It also stays when there is an `error`. */
export function ConfirmDialog({
  open,
  onClose,
  title,
  children,
  confirm,
  cancel = 'Cancel',
  onConfirm,
  busy = false,
  error,
}: {
  open: boolean
  onClose: () => void
  title: string
  /** What will happen. */
  children?: ReactNode
  /** What the button does, for example "Delete". */
  confirm: string
  /** The way back, for example "Keep it". */
  cancel?: string
  onConfirm: () => void
  busy?: boolean
  error?: string | null
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={children}
      alert
      size="sm"
      action={
        // Two answers of the same size, so that neither is chosen for the person.
        <div className="grid w-full grid-cols-2">
          <button
            type="button"
            aria-disabled={busy || undefined}
            onClick={busy ? undefined : onClose}
            className={`${ANSWER} bg-tint hover:bg-tint-2 aria-disabled:opacity-50`}
          >
            {cancel}
          </button>
          <button
            type="button"
            aria-disabled={busy || undefined}
            onClick={busy ? undefined : onConfirm}
            className={`${ANSWER} bg-bad-tint text-bad hover:bg-bad-hover`}
          >
            {busy && <TickRing className="h-5 w-5" />}
            {confirm}
          </button>
        </div>
      }
    >
      {error && (
        <div className="px-pad py-3">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
    </Dialog>
  )
}
