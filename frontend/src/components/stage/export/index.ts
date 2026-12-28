import type { Vec3 } from '../../../lib/framing'
import type { ExportFormat } from '../exporting'
import { Part, scaleTo, Work } from './parts'
import { Solid, solidOf, to3mf, toStl } from './solid'

export interface Order {
  format: ExportFormat
  /** Millimetres. OBJ keeps the size of the model. */
  height: number
  /** The name of the file, without its ending. */
  name: string
}

/** Writes one model in other formats. All of it happens in this browser. */
export class Exporter {
  private shape: Promise<Solid> | null = null

  constructor(
    private readonly parts: Part[],
    private readonly up: Vec3,
  ) {}

  /** The shape for printers. It is worked out once. */
  solid(work: Work): Promise<Solid> {
    if (!this.shape) {
      const shape = solidOf(this.parts, this.up, work)
      this.shape = shape
      // The next one who asks may wait for it to the end.
      shape.catch(() => {
        if (this.shape === shape) this.shape = null
      })
    }
    return this.shape
  }

  async write({ format, height, name }: Order, work: Work): Promise<Blob> {
    if (format === 'obj') return (await import('./obj')).toObj(this.parts, this.up, name, work)
    if (format === 'usdz') return (await import('./usdz')).toUsdz(this.parts, this.up, height, work)
    const solid = await this.solid(work)
    const scale = scaleTo(height, solid.size[2])
    return (format === 'stl' ? toStl : to3mf)(solid, scale, work)
  }
}
