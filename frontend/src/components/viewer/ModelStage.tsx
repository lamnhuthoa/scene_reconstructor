import { Button } from '../ui'
import { makeGlb, ModelState } from './model'
import StageMessage from './StageMessage'

/** Stands on the stage as long as a scene has no GLB. */
export default function ModelStage({ jobId, model, onChoose }: { jobId: string; model: ModelState; onChoose: () => void }) {
  const { since, error, detail } = model
  if (since) {
    return (
      <StageMessage status state="waiting" numbers={false} title="Making the GLB model">
        <p>It takes up to a few minutes, and opens here when it is done.</p>
      </StageMessage>
    )
  }
  if (error && detail) {
    return (
      <StageMessage
        alert
        numbers={false}
        title="The GLB could not be made"
        actions={
          <>
            <Button variant="key" onClick={() => void makeGlb(jobId, detail, false)}>
              Try again
            </Button>
            <Button size="lg" onClick={onChoose}>
              Choose other triangles
            </Button>
          </>
        }
      >
        <p>{error}</p>
      </StageMessage>
    )
  }
  return (
    <StageMessage
      numbers={false}
      title="This scene has no GLB model yet"
      actions={
        <Button variant="key" onClick={onChoose}>
          Make the GLB model
        </Button>
      }
    >
      <p>It is a mesh with a texture, for Three.js, Blender and game engines, made from the splat scene.</p>
    </StageMessage>
  )
}
