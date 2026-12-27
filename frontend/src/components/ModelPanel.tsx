import { useState } from 'react'
import { DETAILS } from '../lib/detail'
import { makeModel } from '../services/api'
import { Detail } from '../types'
import Choice from './Choice'
import { Button, Card, ErrorNote } from './ui'

/** Make the GLB of a scene, or make it again with another triangle count. */
export default function ModelPanel({
  jobId,
  exists,
  onMade,
}: {
  jobId: string
  exists: boolean
  onMade: () => Promise<void>
}) {
  const [detail, setDetail] = useState<Detail>('balanced')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function make() {
    setBusy(true)
    setError(null)
    try {
      await makeModel(jobId, detail)
      await onMade()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not make the GLB model.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="text-center">
      <h2 className="font-semibold">GLB model for Three.js and Blender</h2>
      <p className="mx-auto mt-1 max-w-xl text-sm text-ink-soft">
        A mesh with a texture, made from the scene. Fewer triangles load and draw faster.
      </p>
      <fieldset className="mt-5">
        <legend className="sr-only">Triangles</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {DETAILS.map(({ id, name, description }) => (
            <Choice
              key={id}
              name="model-detail"
              title={name}
              description={description}
              checked={detail === id}
              disabled={busy}
              onSelect={() => setDetail(id)}
            />
          ))}
        </div>
      </fieldset>
      <div className="mt-5 flex flex-col items-center gap-4">
        <Button disabled={busy} onClick={() => void make()}>
          {busy ? 'Making the model, up to a few minutes' : exists ? 'Make it again' : 'Make the GLB model'}
        </Button>
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>
    </Card>
  )
}
