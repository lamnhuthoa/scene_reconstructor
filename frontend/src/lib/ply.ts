const BYTES: Record<string, number> = {
  char: 1, uchar: 1, int8: 1, uint8: 1,
  short: 2, ushort: 2, int16: 2, uint16: 2,
  int: 4, uint: 4, float: 4, int32: 4, uint32: 4, float32: 4,
  double: 8, float64: 8,
}

/**
 * Say what is wrong with a PLY file, or null when it can be drawn.
 * The splat library waits forever on a file that ends too early.
 */
export async function plyProblem(file: Blob): Promise<string | null> {
  const start = await file.slice(0, 16384).text()
  const end = start.indexOf('end_header')
  if (!start.startsWith('ply') || end < 0) return 'This is not a valid PLY file.'
  const header = start.slice(0, end)
  // Compressed splats have their own layout, which the library checks.
  if (/element\s+chunk/.test(header)) return null
  if (!/property\s+\w+\s+(f_dc_0|scale_0)\b/.test(header)) {
    return 'This PLY file holds points or a mesh, not Gaussian splats.'
  }
  const count = Number(/element\s+vertex\s+(\d+)/.exec(header)?.[1] ?? 0)
  const vertex = header.split(/element\s+/).find((part) => part.startsWith('vertex')) ?? ''
  const row = [...vertex.matchAll(/property\s+(\w+)\s+\w+/g)].reduce((sum, [, type]) => sum + (BYTES[type] ?? 0), 0)
  if (count === 0) return 'This file has no splats.'
  return file.size < end + count * row ? 'This file ends too early. It may not have been copied completely.' : null
}
