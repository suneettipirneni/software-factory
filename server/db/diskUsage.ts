import { statfs } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { DiskUsage, Volume } from '../../shared/diskUsage.ts'

async function volume(path: string): Promise<Volume> {
  try {
    // bfree includes blocks reserved for privileged users.
    const { bavail, blocks, bsize } = await statfs(path)
    if (bsize <= 0 || blocks <= 0 || bavail < 0) return { phase: 'unknown' }
    return { phase: 'available', availableBytes: bavail * bsize, totalBytes: blocks * bsize }
  } catch {
    return { phase: 'unknown' }
  }
}

export async function diskUsage(cwd: string, database: string): Promise<DiskUsage> {
  const [checkout, journal] = await Promise.all([
    volume(cwd),
    database === ':memory:' ? { phase: 'memory' as const } : volume(dirname(database)),
  ])
  return { checkout, journal }
}
