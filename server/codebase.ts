import { fileHistory } from './codebaseHistory.ts'
import { identity } from './scopes.ts'
import { searchSource, revision } from './codebaseSearch.ts'
import { constants } from 'node:fs'
import { open, realpath, readdir, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import type {
  SourceIndex,
  Preview,
  SearchResult,
  FileHistory,
  FileComparison,
} from '../shared/codebase.ts'
import { git } from './workingTree.ts'

const digest = z.string().regex(/^[a-f0-9]{64}$/)
const oid = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/)
const input = z.union([
  z
    .object({
      id: digest,
      history: z.literal(true),
      selection: z.object({ head: oid, hash: oid }).strict().optional(),
    })
    .strict(),
  z.object({ id: digest, revision: digest.optional() }).strict(),
  z
    .object({
      search: z
        .object({
          text: z
            .string()
            .min(1)
            .max(160)
            .regex(/^[^\r\n\x00]+$/)
            .refine((t) => !!t.trim()),
          path: z.string().max(400),
          matchCase: z.boolean(),
        })
        .strict(),
    })
    .strict(),
  z.object({}).strict(),
])
const skip = new Set([
  'node_modules',
  'target',
  'dist',
  'build',
  'vendor',
  'release',
  'coverage',
  '__pycache__',
  'out',
  'test-results',
  'venv',
])
const limit = 5000
const maxBytes = 192 * 1024
function eligible(path: string) {
  return (
    path.length < 400 &&
    !/[\x00-\x1f\\\ufffd]/.test(path) &&
    path.split('/').every((s) => s && !s.startsWith('.') && !skip.has(s)) &&
    !/(?:^|[/_.-])(secrets?|credentials?|private[-_]?key|tokens?)(?:[/_.-]|$)/i.test(path) &&
    /(?:\.(?:[cm]?[jt]sx?|css|less|scss|vue|svelte|html|mdx?|rs|go|py|rb|swift|java|kt|c|cc|h|hpp|cpp|cs|sql|graphql|sh|exs?|php|dart)|^package\.json)$/i.test(
      path,
    )
  )
}
async function scan(root: string) {
  const exists = await lstat(join(root, '.git')).then(
    () => true,
    (e) => {
      if (e.code === 'ENOENT') return false
      throw e
    },
  )
  if (exists) {
    const paths = (await git(root, ['ls-files', '--cached', '-z'], 16 * 1024 * 1024))
      .toString()
      .split('\0')
    return { tracked: true, paths: [...new Set(paths.filter(eligible))], limited: false }
  }
  // The non-Git fallback is limited to regular files under visible source directories.
  const paths: string[] = []
  const pending = ['']
  let visited = 0
  while (pending.length && paths.length < limit && visited++ < 800) {
    const dir = pending.shift()!
    const entries = await readdir(join(root, dir), { withFileTypes: true })
    for (const e of entries) {
      const path = dir + e.name
      if (e.isDirectory() && !e.name.startsWith('.') && !skip.has(e.name) && path.length < 400)
        pending.push(path + '/')
      if (e.isFile() && eligible(path)) paths.push(path)
    }
  }
  return { tracked: false, paths, limited: !!pending.length }
}
async function preview(root: string, path: string): Promise<Preview> {
  const name = join(root, path)
  if ((await realpath(name)) !== name) throw Error('Linked files are not available.')
  const file = await open(name, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.nlink > 1 || stat.size > maxBytes)
      throw Error('Preview requires a regular source file up to 192 KB.')
    const data = Buffer.alloc(stat.size + 1)
    const { bytesRead } = await file.read(data)
    if (bytesRead !== stat.size || bytesRead > maxBytes || data.subarray(0, bytesRead).includes(0))
      throw Error('This file cannot be previewed.')
    return { name: path, contents: data.toString('utf8', 0, bytesRead) }
  } finally {
    await file.close()
  }
}
async function checks(root: string) {
  try {
    const { scripts, packageManager } = JSON.parse((await preview(root, 'package.json')).contents)
    const tool =
      ['pnpm', 'yarn', 'bun', 'npm'].find((t) => String(packageManager).startsWith(t + '@')) ||
      (await lstat(join(root, 'pnpm-lock.yaml')).then(
        () => 'pnpm',
        () => 'npm',
      ))
    return Object.keys(scripts || {})
      .filter((s) => /^(test|check|typecheck|lint|build)(:[a-zA-Z0-9_-]+)*$/.test(s))
      .slice(0, 24)
      .map((s) => tool + ' run ' + s)
  } catch {
    return []
  }
}
export function codebase(cwd: string) {
  let index: SourceIndex | undefined
  let checkout: string | undefined
  return async (
    body: unknown,
  ): Promise<Preview | SourceIndex | SearchResult | FileHistory | FileComparison> => {
    const query = input.parse(body)
    const root = await realpath(cwd)
    const key = identity(root)
    if (!key || (('search' in query || 'id' in query) && index && key !== checkout))
      throw Error('The checkout changed. Refresh the source list.')
    if ('search' in query) {
      if (!index) throw Error('Refresh the source list before searching.')
      return searchSource(index, query.search, (path) => preview(root, path))
    }
    if ('id' in query) {
      const snapshot = index
      const path = snapshot?.files.find((f) => f.id === query.id)?.path
      if (!path) throw Error('Refresh the source list and try again.')
      const file = await preview(root, path)
      if ('history' in query) {
        if (!snapshot?.tracked || index !== snapshot || identity(root) !== key)
          throw Error('Refresh the tracked source list before opening history.')
        const result = await fileHistory(root, path, maxBytes, query.selection)
        if (index !== snapshot || identity(root) !== checkout)
          throw Error('The checkout changed. Refresh the source list.')
        return result
      }
      if (query.revision && revision(file.contents) !== query.revision)
        throw Error('The file changed since the search. Run the search again.')
      return file
    }
    const { paths, tracked, limited } = await scan(root)
    const files = paths
      .slice(0, limit)
      .sort()
      .map((path) => ({ path, id: createHash('sha256').update(path).digest('hex') }))
    const next = {
      files,
      limited: limited || paths.length > limit,
      tracked,
      commands: paths.includes('package.json') ? await checks(root) : [],
    }
    if (identity(root) !== key) throw Error('The checkout changed. Refresh the source list.')
    checkout = key
    index = next
    return next
  }
}
