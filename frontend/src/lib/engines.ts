interface EngineText {
  name: string
  description: string
}

/** Text for every engine id the server can report. */
const TEXT: Record<string, EngineText> = {
  '3dgrt': {
    name: '3DGRT',
    description: 'The original pipeline. NVIDIA ray tracing of Gaussians.',
  },
  '3dgut': {
    name: '3DGUT',
    description: 'From the same install. Rasterised, so it usually trains and draws faster.',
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
    description: 'ALIKED and LightGlue. For little texture, little overlap or changing light.',
  },
  sift_global: {
    name: 'Many photos',
    description: 'Solves all cameras at once, which is faster for large sets.',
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

export function engineText(id: string): EngineText {
  return TEXT[id] ?? { name: id, description: '' }
}
