import { useEffect, useState } from 'react'
import { LossCurve, LossCurvePoint } from '../../types'
import { pointsOf } from './scale'

const NONE: LossCurvePoint[] = []

/** The training error of a scene. It is an extra, so the page works without it. */
export function useCurve(url: string | null): LossCurvePoint[] {
  const [loaded, setLoaded] = useState<{ url: string; points: LossCurvePoint[] } | null>(null)
  useEffect(() => {
    if (!url) return
    let active = true
    fetch(url)
      .then((response) => (response.ok ? response.json() : null))
      .then((curve: LossCurve | null) => {
        if (active) setLoaded({ url, points: pointsOf(curve) })
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [url])
  return loaded?.url === url ? loaded.points : NONE
}
