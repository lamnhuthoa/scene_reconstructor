interface Cut {
  x: number
  y: number
  width: number
  height: number
  /** The subject reaches out of the picture. */
  touchesEdge: boolean
}

/** Copies a canvas, or a part of it. Null when the browser gives no 2D canvas. */
export function copyCanvas(source: HTMLCanvasElement, cut?: Omit<Cut, 'touchesEdge'>, scale = 1): HTMLCanvasElement | null {
  const { x, y, width, height } = cut ?? { x: 0, y: 0, width: source.width, height: source.height }
  const copy = document.createElement('canvas')
  copy.width = Math.max(1, Math.round(width * scale))
  copy.height = Math.max(1, Math.round(height * scale))
  const context = copy.getContext('2d')
  if (!context) return null
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, x, y, width, height, 0, 0, copy.width, copy.height)
  return copy
}

/** Where the drawn part of a transparent picture lies. Null when nothing is drawn. */
export function findSubject(source: HTMLCanvasElement): Cut | null {
  // A small copy is quick to read and accurate enough.
  const scale = Math.min(1, 200 / Math.max(source.width, source.height))
  const small = copyCanvas(source, undefined, scale)
  const context = small?.getContext('2d')
  if (!small || !context) return null
  const { width, height } = small
  const { data } = context.getImageData(0, 0, width, height)
  let [left, top, right, bottom] = [width, height, -1, -1]
  let onEdge = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3]
      if (alpha < 48) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
      if (alpha > 128 && (x === 0 || y === 0 || x === width - 1 || y === height - 1)) onEdge++
    }
  }
  if (right < 0) return null
  const from = (at: number) => Math.max(0, Math.floor((at - 1) / scale))
  const to = (at: number, size: number) => Math.min(size, Math.ceil((at + 2) / scale))
  return {
    x: from(left),
    y: from(top),
    width: to(right, source.width) - from(left),
    height: to(bottom, source.height) - from(top),
    // A few stray splats may touch it.
    touchesEdge: onEdge > (width + height) * 0.04,
  }
}

/** Removes the faint haze that splats leave around a subject, which would end in a hard edge. */
export function clearHaze(picture: HTMLCanvasElement) {
  const context = picture.getContext('2d')
  if (!context) return
  const image = context.getImageData(0, 0, picture.width, picture.height)
  for (let i = 3; i < image.data.length; i += 4) {
    const alpha = image.data[i]
    if (alpha < 80) image.data[i] = Math.max(0, (alpha - 40) * 2)
  }
  context.putImageData(image, 0, 0)
}
