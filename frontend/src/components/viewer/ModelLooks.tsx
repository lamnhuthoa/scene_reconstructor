import { ReactNode, useEffect, useRef, useState } from 'react'
import type { Layer, LayerId, Look } from '../stage/looks'
import type { ModelStage, SceneStage } from '../stage/useSceneStage'
import { Check, Dialog, Segmented } from '../ui'

const LOOKS: { value: Look; label: string; title: string }[] = [
  { value: 'lit', label: 'Lit', title: 'The whole material, with light and shadow' },
  { value: 'unlit', label: 'Unlit', title: 'Only the colours, without light' },
  { value: 'solid', label: 'Solid', title: 'Only the shape, in grey' },
]

/** What a layer without a picture says about itself. */
const without = ({ value }: Layer) => (value === null ? 'Not in this file' : `${Math.round(value * 100)}% everywhere`)

function Swatch({ layer }: { layer: Layer }) {
  if (layer.preview) return <img src={layer.preview} alt="" className="corner h-10 w-10 shrink-0 object-cover" />
  const grey = layer.value === null ? undefined : `rgb(${[1, 1, 1].map(() => Math.round(layer.value! * 255)).join(' ')})`
  return <span className="corner h-10 w-10 shrink-0 bg-tint-2" style={{ background: grey }} />
}

function LayerButton({ on, disabled, title, onClick, children }: { on?: boolean; disabled?: boolean; title?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={`corner flex min-w-0 items-center gap-2 p-1 text-left text-meta font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 max-xl:flex-col max-xl:gap-1 max-xl:text-center xl:pr-3 ${
        on ? 'bg-dark text-on-dark' : 'text-ink-2 enabled:hover:bg-tint enabled:hover:text-ink'
      }`}
    >
      {children}
    </button>
  )
}

/** The pictures of the material as they lie in the file, with the cut-open surface over them. */
function UvDialog({ stage, model, first, onClose }: { stage: SceneStage; model: ModelStage; first: LayerId; onClose: () => void }) {
  const { layers, hasUv, materials } = model.info
  const pictures = layers.filter(({ preview }) => preview)
  const [id, setId] = useState<LayerId>(pictures.some((layer) => layer.id === first) ? first : (pictures[0]?.id ?? 'colour'))
  const [lines, setLines] = useState(hasUv)
  const canvas = useRef<HTMLCanvasElement>(null)
  const size = layers.find((layer) => layer.id === id)?.size
  const { picture, uvLines } = stage
  const draw = useRef({ picture, uvLines })
  useEffect(() => {
    draw.current = { picture, uvLines }
  })

  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    const { width, height } = context.canvas
    context.clearRect(0, 0, width, height)
    const flat = draw.current.picture(id)
    if (flat) context.drawImage(flat, 0, 0, width, height)
    if (!lines) return
    const uv = draw.current.uvLines(width, '#ff7a52')
    if (uv) context.drawImage(uv, 0, 0)
  }, [id, lines])

  return (
    <Dialog
      open
      onClose={onClose}
      title="Textures and UV"
      description={
        <p>
          {size ? `${size[0]} x ${size[1]} pixels. ` : 'This file has no pictures. '}
          {hasUv ? 'The lines show how the surface is cut open and laid flat.' : 'This model has no UV map.'}
          {materials > 1 && ` The model has ${materials} materials; this is the largest one.`}
        </p>
      }
      size="lg"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-pad py-3">
        {pictures.length > 1 && (
          <Segmented<LayerId>
            label="Texture"
            options={pictures.map((layer) => ({ value: layer.id, label: layer.name }))}
            value={id}
            onChange={setId}
            fit="content"
            className="min-w-0 max-sm:w-full sm:flex-1"
          />
        )}
        {hasUv && (
          <Check checked={lines} onChange={(event) => setLines(event.target.checked)}>
            UV lines
          </Check>
        )}
      </div>
      <div className="bg-well px-pad py-4">
        <canvas ref={canvas} width={1536} height={1536} role="img" aria-label={`${layers.find((layer) => layer.id === id)?.name} texture${lines ? ' with the UV lines' : ''}`} className="mx-auto block aspect-square w-full max-w-[min(100%,44dvh)] bg-panel" />
      </div>
    </Dialog>
  )
}

/** Under the stage of a model: how to draw it, and the layers of its material. */
export default function ModelLooks({ stage, model }: { stage: SceneStage; model: ModelStage }) {
  const [uv, setUv] = useState(false)
  const { info, look, wires } = model
  const shown = info.layers.find((layer) => layer.look === look)
  const plain = LOOKS.some(({ value }) => value === look)
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t bg-panel px-pad py-2">
      <Segmented<Look>
        label="How to draw the model"
        options={LOOKS}
        // While one layer is shown, none of the three is.
        value={plain ? look : ('' as Look)}
        onChange={(next) => stage.setLook(next, wires)}
        className="w-52 shrink-0 max-sm:min-w-0 max-sm:flex-1"
      />
      <Check checked={wires} onChange={(event) => stage.setLook(look, event.target.checked)}>
        Wireframe
      </Check>
      <div role="group" aria-label="Layers of the material" className="grid grid-cols-5 gap-1 max-lg:w-full lg:ml-auto xl:flex">
        {info.layers.map((layer) => (
          <LayerButton
            key={layer.id}
            on={layer.look === look}
            disabled={!layer.preview && layer.value === null && layer.id !== 'colour'}
            title={layer.preview ? `Show only ${layer.name.toLowerCase()}` : without(layer)}
            onClick={() => stage.setLook(layer.look === look ? info.start : layer.look, wires)}
          >
            <Swatch layer={layer} />
            <span className="min-w-0 leading-4">{layer.name}</span>
          </LayerButton>
        ))}
        <LayerButton disabled={!info.hasUv && !info.layers.some(({ preview }) => preview)} onClick={() => setUv(true)} title="Textures and UV, laid flat">
          <span aria-hidden="true" className="uv-sign corner h-10 w-10 shrink-0" />
          <span className="leading-4">UV</span>
        </LayerButton>
      </div>
      {uv && <UvDialog stage={stage} model={model} first={shown?.id ?? 'colour'} onClose={() => setUv(false)} />}
    </div>
  )
}
