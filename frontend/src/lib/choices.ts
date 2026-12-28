import { Detail } from '../types'

/** How long a scene is trained. */
export const QUALITIES = [
  { iterations: 7000, name: 'Quick', note: 'A first look, to check the photos.' },
  { iterations: 15000, name: 'Standard', note: 'Good balance of time and detail.' },
  { iterations: 30000, name: 'High quality', note: 'The usual length for final results.' },
  { iterations: 50000, name: 'Ultra', note: 'Finest detail, and the longest wait.' },
]

/** `note` is for one line in a narrow panel, `description` is longer where there is room. */
export const KEEPS: { cutout: boolean; name: string; note: string; description?: string }[] = [
  { cutout: false, name: 'Whole scene', note: 'Rooms, buildings and places.' },
  {
    cutout: true,
    name: 'Only the object',
    note: 'Removes the background around it.',
    description: 'Removes the background, for example around a guitar.',
  },
]

/** One line for each way of photo matching. */
export const MATCHING: Record<string, string> = {
  sift: 'For sharp photos with plenty of overlap.',
  aliked_lightglue: 'For few photos, or little to see on them.',
}

/** How the camera looked at the object of a single photo. */
export const ANGLES: { id: string; name: string; note: string; description?: string }[] = [
  {
    id: 'level',
    name: 'Level',
    note: 'You see the side, hardly any of the top.',
    description: 'You see the side, hardly any of the top. Gives the best shape.',
  },
  { id: 'above', name: 'A little above', note: 'You see the side and some of the top.' },
  { id: 'high', name: 'High above', note: 'You look into a cup or down onto a plate.' },
]

/** The only engine that turns its model back by the camera angle. */
export const hasAngle = (engine: string | null | undefined) => engine === 'triposr'

/** "High quality", or null for a number of steps that has no name. */
export function qualityName(iterations: number | null | undefined): string | null {
  return QUALITIES.find((quality) => quality.iterations === iterations)?.name ?? null
}

/** The most triangles that a GLB model gets. */
export const TRIANGLES: Record<Detail, string> = { light: '20,000', balanced: '50,000', detailed: '120,000' }
