import { EngineOption } from '../types'

interface EngineText {
  name: string
  description: string
}

/** Text for every engine id the server can report. */
const TEXT: Record<string, EngineText> = {
  // No longer offered. Kept so that older jobs still show their name.
  '3dgrut': {
    name: '3DGRUT',
    description: 'NVIDIA 3DGRUT.',
  },
  '3dgrt': {
    name: '3DGRT',
    description: 'NVIDIA ray tracing of Gaussians.',
  },
  '3dgut': {
    name: '3DGUT',
    description: 'NVIDIA 3DGRUT. Best quality, and needs an NVIDIA card with CUDA.',
  },
  brush: {
    name: 'Brush',
    description: 'Runs on NVIDIA, AMD, Intel and Apple graphics.',
  },
  sift: {
    name: 'Standard',
    description: 'SIFT features. Best for sharp photos with plenty of overlap.',
  },
  aliked_lightglue: {
    name: 'Difficult photos',
    description: 'ALIKED and LightGlue. For few photos, little texture or changing light. Slow without a graphics card.',
  },
  // No longer offered. Kept so that older jobs still show their name.
  sift_global: {
    name: 'Many photos',
    description: 'Solves all cameras at once.',
  },
  triposr: {
    name: 'TripoSR',
    description: 'Quick, coloured model. About 6 GB of graphics memory, or slowly without any.',
  },
  stable_fast_3d: {
    name: 'Stable Fast 3D',
    description: 'Quick model with a texture image. About 6 GB of graphics memory.',
  },
  triposg: {
    name: 'TripoSG',
    description: 'More detailed shape, without colours. At least 8 GB of graphics memory.',
  },
}

/** Engines that build a model from one photo, without finding cameras. */
export const ONE_PHOTO_ENGINES = ['triposr', 'stable_fast_3d', 'triposg']

/** Text for an id; engines people add themselves bring their own. */
export function engineText(id: string, engine?: EngineOption): EngineText {
  const words = id.replace(/_/g, ' ')
  return (
    TEXT[id] ?? {
      name: engine?.name || words.charAt(0).toUpperCase() + words.slice(1),
      description: engine?.description ?? '',
    }
  )
}
