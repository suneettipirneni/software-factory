import { isDeepStrictEqual } from 'node:util'
import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { mkdtemp, mkdir, rm, writeFile, lstat, open } from 'node:fs/promises'
import { request } from 'node:http'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { syncHeader } from '../../shared/production/apiPreview.ts'

export type ApiEvidence = { reads: number; writes: number; restarted?: true }

// Only the service operator can enable execution. Never opt in based on
// text in the checkout or a model's output. There is no unsandboxed fallback.
export function localApiEnabled() {
  return (
    process.platform === 'darwin' &&
    !process.versions.electron &&
    process.env.FACTORY_NODE_SQLITE_QA === '1' &&
    Number(process.versions.node.split('.')[0]) >= 24
  )
}

const profile = `(version 1)
(deny default)
(import "system.sb")
(allow process-exec (literal (param "NODE")))
(allow file-read* (literal (param "NODE")) (subpath "/System/Library")
  (subpath "/usr/lib") (subpath "/usr/share") (subpath (param "WORK")))
(allow file-read-metadata (literal "/private") (literal "/private/tmp") (literal "/"))
(allow file-write* (subpath (param "DATA")) (literal "/dev/null"))
(allow sysctl-read)
(allow network-bind network-inbound (local unix-socket (literal (param "SOCKET"))))`

export const apiRequest = z.strictObject({
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  path: z
    .string()
    .max(4096)
    .regex(/^\/api\/[!-~]*$/),
  body: z.string().max(65536).optional(),
  sync: z
    .record(z.string().regex(syncHeader), z.string().regex(/^[ -~]{1,1024}$/))
    .refine((values) => Object.keys(values).length <= 6)
    .optional(),
  key: z
    .string()
    .regex(/^[ -~]{1,255}$/)
    .optional(),
})
const maxBytes = 256 * 1024

// The child can only listen on one private socket. Neither side receives
// cookies, authorization, redirect headers, or a host selected by app code.
export function queryApi(
  socketPath: string,
  method: string,
  path: string,
  body?: Buffer | null,
  key?: string,
  sync?: Record<string, string>,
) {
  return new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
    const req = request(
      {
        socketPath,
        method,
        path,
        agent: false,
        signal: AbortSignal.timeout(3500),
        headers: {
          ...sync,
          ...(key ? { 'idempotency-key': key } : {}),
          'content-type': 'application/json',
          'content-length': body?.length ?? 0,
        },
      },
      (res) => {
        const parts: Buffer[] = []
        let size = 0
        res.on('error', reject)
        res.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > maxBytes) res.destroy(Error('Response too large'))
          else parts.push(chunk)
        })
        res.on('end', () => resolve({ status: res.statusCode ?? 502, body: Buffer.concat(parts) }))
      },
    )
    req.on('error', reject)
    req.end(body ?? undefined)
  })
}

export async function startLocalApi(server: string, html: string, signal: AbortSignal) {
  if (!localApiEnabled()) throw Error('Local API sandbox unavailable.')
  signal.throwIfAborted()
  const root = await mkdtemp('/private/tmp/factory-api-')
  const data = join(root, 'data')
  const socket = join(data, 'app.sock')
  const cleanup = () =>
    void rm(root, { recursive: true, force: true, maxRetries: 2 }).catch(() => {})
  let phase: 'running' | 'restarting' | 'closed' = 'running'
  let terminate = () => cleanup()
  function stop() {
    phase = 'closed'
    terminate()
  }
  const db = join(data, 'app.sqlite')
  const counts: ApiEvidence = { reads: 0, writes: 0 }
  try {
    await mkdir(data)
    await mkdir(join(root, 'public'))
    await writeFile(join(root, 'public/index.html'), html)
    await writeFile(join(root, 'server.mjs'), server)
    async function launch(socket: string) {
      signal.throwIfAborted()
      const child = spawn(
        '/usr/bin/sandbox-exec',
        [
          '-D',
          'NODE=' + process.execPath,
          '-D',
          'WORK=' + root,
          '-D',
          'DATA=' + data,
          '-D',
          'SOCKET=' + socket,
          '-p',
          profile,
          process.execPath,
          '--permission',
          '--allow-fs-read=' + root,
          '--allow-fs-write=' + data,
          '--max-old-space-size=128',
          'server.mjs',
        ],
        { cwd: root, stdio: 'ignore', env: { DB_PATH: db, SOCKET_PATH: socket, TMPDIR: data } },
      )
      let closed = false
      const timer = setTimeout(() => stop(), 300000)
      timer.unref()
      terminate = () => {
        if (closed) return
        closed = true
        clearTimeout(timer)
        signal.removeEventListener('abort', stop)
        if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
      }
      child.on('error', stop)
      const done = new Promise<void>((resolve) =>
        child.once('close', () => {
          if (!closed || phase !== 'restarting') {
            stop()
            cleanup()
          }
          resolve()
        }),
      )
      signal.addEventListener('abort', stop, { once: true })
      for (let i = 0; i < 100 && !closed; i++) {
        if (
          await lstat(socket).then(
            (s) => s.isSocket(),
            () => false,
          )
        )
          break
        await delay(40, undefined, { signal })
      }
      if (closed || !(await lstat(socket)).isSocket()) throw Error('Backend unavailable')
      const page = await queryApi(socket, 'GET', '/')
      if (page.status !== 200 || !page.body.equals(Buffer.from(html)))
        throw Error('Unexpected app document')
      // Require an actual database file before taking any credit for a run.
      if (!(await lstat(db)).isFile()) throw Error('Database unavailable')
      const file = await open(db, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
      try {
        if (!(await file.stat()).isFile()) throw Error('Expected a regular database file')
        const buffer = Buffer.alloc(16)
        await file.read(buffer, 0, 16, 0)
        if (buffer.toString() !== 'SQLite format 3\0') throw Error('Expected SQLite')
      } finally {
        await file.close()
      }
      return { done }
    }
    const first = await launch(socket)
    let inFlight = 0
    const before = new Map<string, Buffer>()
    async function invoke(input: unknown) {
      if (phase !== 'running' || inFlight >= 12) throw Error('Preview unavailable.')
      const request = apiRequest.parse(input)
      const url = new URL(request.path, 'https://qa.invalid')
      const body = request.body ? Buffer.from(request.body) : null
      if (
        url.origin !== 'https://qa.invalid' ||
        !url.pathname.startsWith('/api/') ||
        (body?.length ?? 0) > 65536
      )
        throw Error('Invalid request.')
      inFlight++
      try {
        const response = await queryApi(
          socket,
          request.method,
          url.pathname + url.search,
          body,
          request.key,
          request.sync,
        )
        if (
          phase !== 'running' ||
          response.status < 200 ||
          (response.status >= 300 && response.status < 400)
        )
          throw Error('Preview unavailable.')
        if (
          request.method === 'GET' &&
          !counts.writes &&
          !Object.keys(request.sync ?? {}).length &&
          response.status === 200 &&
          before.size < 4
        )
          before.set(url.pathname + url.search, response.body)
        if (response.status < 300) counts[request.method === 'GET' ? 'reads' : 'writes']++
        return { status: response.status, body: response.body.toString('utf8') }
      } finally {
        inFlight--
      }
    }
    // Freeze the browser bridge, then compare a changed application read
    // across two different processes using the very same SQLite store. No
    // client-side state, write replay or probe traffic contributes to QA counts.
    async function verifyRestart() {
      if (phase !== 'running' || !counts.writes || !before.size) return false
      phase = 'restarting'
      try {
        while (inFlight) await delay(15, undefined, { signal })
        for (const [path, initial] of before) {
          const saved = await queryApi(socket, 'GET', path)
          if (
            saved.status !== 200 ||
            isDeepStrictEqual(JSON.parse(initial.toString()), JSON.parse(saved.body.toString()))
          )
            continue
          signal.throwIfAborted()
          if (phase !== 'restarting') return false
          terminate()
          await first.done
          signal.throwIfAborted()
          if (phase !== 'restarting') return false
          const fresh = join(data, 'reopened.sock')
          await launch(fresh)
          const reopened = await queryApi(fresh, 'GET', path)
          signal.throwIfAborted()
          if (
            phase !== 'restarting' ||
            reopened.status !== 200 ||
            !isDeepStrictEqual(
              JSON.parse(saved.body.toString()),
              JSON.parse(reopened.body.toString()),
            )
          )
            return false
          counts.restarted = true
          return true
        }
        return false
      } finally {
        stop()
        cleanup()
      }
    }
    return { invoke, stop, counts, verifyRestart }
  } catch (error) {
    stop()
    throw error
  }
}
