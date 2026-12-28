import { OutIcon } from '../icons'
import { Button, ButtonLink } from '../ui'
import StageMessage from './StageMessage'
import { canEmbedViser, Viser } from './viser'

/** Another key loads the frame again. */
export default function ViserStage({ viser, name, round }: { viser: Viser; name: string; round: number }) {
  if (!viser.url) return null
  if (!canEmbedViser()) {
    return (
      <StageMessage
        title="Viser opens in a new tab"
        numbers={false}
        actions={
          <ButtonLink href={viser.url} target="_blank" rel="noopener noreferrer" variant="key">
            <OutIcon />
            Open viser
          </ButtonLink>
        }
      >
        <p>
          It runs, but your browser does not show it inside this page, because it comes from your computer without encryption. If nothing
          opens, use the computer that runs the backend.
        </p>
      </StageMessage>
    )
  }
  return (
    <iframe
      key={`${viser.url} ${round}`}
      title={`NVIDIA viser with ${name}`}
      src={viser.url}
      allow="cross-origin-isolated"
      // Without this attribute an isolated page shows no page of another server.
      {...{ credentialless: true }}
      className="min-h-0 w-full flex-1 border-0 bg-raise"
    />
  )
}

/** Stands where the tools of the stage are, because those do nothing here. */
export function ViserTools({ viser, onReload }: { viser: Viser; onReload: () => void }) {
  return (
    <div className="flex min-h-12 flex-1 items-center justify-center gap-1 xl:justify-end">
      {canEmbedViser() && viser.url && (
        <>
          <Button variant="word" onClick={onReload}>
            Reload
          </Button>
          <ButtonLink variant="word" href={viser.url} target="_blank" rel="noopener noreferrer">
            Open in a new tab
          </ButtonLink>
        </>
      )}
      <Button variant="word" busy={viser.busy} onClick={() => void viser.stop()}>
        Stop viser
      </Button>
    </div>
  )
}
