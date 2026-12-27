declare module '@mkkellogg/gaussian-splats-3d' {
  export const LogLevel: {
    None: number
    Info: number
    Debug: number
  }

  export const RenderMode: {
    Always: number
    OnChange: number
    Never: number
  }

  export const SceneRevealMode: {
    Default: number
    Gradual: number
    Instant: number
  }

  export const SceneFormat: {
    Ply: number
    Splat: number
    KSplat: number
  }

  export class Viewer {
    constructor(options?: Record<string, unknown>)
    addSplatScene(url: string, options?: Record<string, unknown>): Promise<void>
    addSplatScenes(scenes: Array<Record<string, unknown>>): Promise<void>
    start(): void
    stop(): void
    update(): void
    render(): void
    dispose(): Promise<void>
    getSplatMesh(): { getSplatCount(): number; computeBoundingBox(applyTransforms?: boolean): import('three').Box3 }
  }

  export class DropInViewer {
    constructor(options?: Record<string, unknown>)
    addSplatScene(url: string, options?: Record<string, unknown>): Promise<void>
    addSplatScenes(scenes: Array<Record<string, unknown>>): Promise<void>
  }
}
