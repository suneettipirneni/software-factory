export type Volume =
  { phase: 'available'; availableBytes: number; totalBytes: number } | { phase: 'unknown' }

export type DiskUsage = {
  checkout: Volume
  journal: Volume | { phase: 'memory' }
}

const MiB = 1024 ** 2

export function volumePressure(volume: Volume): 'normal' | 'low' | 'critical' | 'unknown' {
  if (volume.phase === 'unknown') return 'unknown'
  if (volume.availableBytes < 64 * MiB) return 'critical'
  if (volume.availableBytes < 1024 * MiB) return 'low'
  return 'normal'
}
