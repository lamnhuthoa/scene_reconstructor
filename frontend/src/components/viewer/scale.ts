import { LossCurve, LossCurvePoint } from '../../types'

/** The points that can be drawn, in the order of the steps. */
export function pointsOf(curve: LossCurve | null | undefined): LossCurvePoint[] {
  if (!Array.isArray(curve?.points)) return []
  return curve.points
    .filter((point) => Number.isFinite(point?.step) && Number.isFinite(point?.loss))
    .sort((a, b) => a.step - b.step)
}

/** Round numbers from 0 to at least `highest`, with two to four steps. */
export function ticksUpTo(highest: number): number[] {
  const most = highest > 0 ? highest : 1
  const power = 10 ** Math.floor(Math.log10(most))
  // The highest value is often a round number with an error in its last digit.
  const step = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5].map((part) => part * power).find((part) => most / part <= 4 + 1e-9)!
  const count = Math.max(2, Math.ceil(most / step - 1e-9))
  return Array.from({ length: count + 1 }, (_, index) => index * step)
}

/** As many digits as the steps need, the same for all of them. */
export function digitsOf(step: number): number {
  for (let digits = 0; digits < 8; digits++) if (Math.abs(step * 10 ** digits - Math.round(step * 10 ** digits)) < 1e-6) return digits
  return 8
}
