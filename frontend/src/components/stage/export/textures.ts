import type { Texture } from 'three'
import { draw, LayerId, Source, textureOf, valueOf } from '../looks'

/** How a picture of a material is kept in a file. */
export interface Picture {
  extension: 'jpg' | 'png'
  bytes: Uint8Array
}

/** Photos stay JPEG, and everything else is kept without a loss. */
export async function pictureOf(material: Source, id: LayerId): Promise<Picture | null> {
  const texture: Texture | null = textureOf(material, id)
  const canvas = texture && draw(texture, id, valueOf(material, id) ?? 1, Infinity)
  if (!canvas) return null
  const jpeg = texture.userData.mimeType === 'image/jpeg'
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, jpeg ? 'image/jpeg' : 'image/png', 0.95))
  if (!blob) throw new Error('A texture could not be written.')
  return { extension: jpeg ? 'jpg' : 'png', bytes: new Uint8Array(await blob.arrayBuffer()) }
}
