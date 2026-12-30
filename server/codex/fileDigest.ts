import { createHash } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
} from 'node:fs'
import { join } from 'node:path'
import { sensitive } from '../untracked.ts'

export type TestWorkspace = { cwd: string; check: () => void; checkout?: () => Promise<string> }

// Only inspect bounded literal files in the pinned checkout. Never execute
// commands from the transcript or include file contents in goal history.
export function fileDigest(workspace: TestWorkspace, path: string, purpose: 'test' | 'output') {
  const parts = path.split('/')
  if (
    !constants.O_NOFOLLOW ||
    sensitive.test(path) ||
    parts.length > 12 ||
    parts.some((p) => !/^[\w@][\w@. -]*$/.test(p) || p.endsWith('.') || p.endsWith(' ')) ||
    (purpose === 'test' && !/\.[cm]?[jt]sx?$/.test(path))
  )
    throw Error()
  workspace.check()
  const root = realpathSync(workspace.cwd)
  const file = join(root, ...parts)
  function inspect() {
    let dir = root
    for (const part of parts.slice(0, -1)) {
      dir = join(dir, part)
      if (!lstatSync(dir).isDirectory() || lstatSync(join(dir, '.git'), { throwIfNoEntry: false }))
        throw Error()
    }
    const s = lstatSync(file, { bigint: true })
    if (!s.isFile() || s.nlink !== 1n || s.size > 524288n || realpathSync(file) !== file)
      throw Error()
    return s
  }
  const before = inspect()
  function same(s: typeof before) {
    if (
      s.dev !== before.dev ||
      s.ino !== before.ino ||
      s.size !== before.size ||
      s.ctimeNs !== before.ctimeNs ||
      s.mtimeNs !== before.mtimeNs
    )
      throw Error()
  }
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    same(fstatSync(fd, { bigint: true }))
    const bytes = Buffer.alloc(Number(before.size))
    if (readSync(fd, bytes) !== bytes.length) throw Error()
    same(inspect())
    workspace.check()
    const hash = createHash('sha256')
    if (purpose === 'output') hash.update(String(before.mode) + '\0')
    return hash.update(bytes).digest('hex')
  } finally {
    closeSync(fd)
  }
}
