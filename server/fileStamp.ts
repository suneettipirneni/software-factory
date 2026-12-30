import { lstat } from 'node:fs/promises'
import { join } from 'node:path'

// Callers supply validated, repository-relative paths. Do not descend through links.
export async function stamp(cwd: string, path: string) {
  let current = cwd
  const parts = path.split('/')
  for (const [i, name] of parts.entries()) {
    current = join(current, name)
    const stat = await lstat(current, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!stat) return 'missing'
    if (i === parts.length - 1)
      return stat.isFile() && stat.nlink === 1n
        ? [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size, stat.mode].join(':')
        : undefined
    if (!stat.isDirectory()) return undefined
  }
}
