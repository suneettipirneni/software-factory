import { qaWorkspace } from './qaWorkspace.ts'
import { constants } from 'node:fs'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { join, extname } from 'node:path'
import type { Page } from 'playwright-core'

const types: Record<string, string> = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.hdr': 'application/octet-stream',
}

// The agent supplies neither paths nor URLs. Read only ordinary, single-link
// build artifacts and freeze them before Chromium receives the first byte.
export async function captureBundle(root: string, copy: 'A' | 'B' | 'Original' | '') {
  const dist = join(root, copy, 'dist')
  const files = new Map<string, Buffer>()
  let remaining = 64 * 1024 * 1024
  for (const folder of ['', 'assets']) {
    const dir = join(dist, folder)
    const info = await lstat(dir).catch(() => undefined)
    if (!info && folder) continue
    if (!info?.isDirectory() || (await realpath(dir)) !== dir)
      throw Error('Invalid build directory')
    const entries = await readdir(dir)
    if (entries.length > 4096) throw Error('Too many assets')
    for (const name of entries) {
      if (
        name !== 'index.html' &&
        (!/^[\w-][\w.-]*$/.test(name) || extname(name) === '.html' || !types[extname(name)])
      )
        continue
      const path = join(dir, name)
      // Darwin O_NOFOLLOW_ANY rejects symlinks in parent components too.
      if (!(await lstat(path)).isFile()) throw Error('Not a build file')
      const file = await open(
        path,
        constants.O_RDONLY |
          constants.O_NONBLOCK |
          (process.platform === 'darwin' ? 0x20000000 : constants.O_NOFOLLOW),
      )
      try {
        const stat = await file.stat()
        if (
          !stat.isFile() ||
          stat.nlink !== 1 ||
          stat.size > remaining ||
          (await realpath(path)) !== path
        )
          throw Error('Invalid asset')
        if (process.platform === 'linux' && (await realpath('/proc/self/fd/' + file.fd)) !== path)
          throw Error('Outside build')
        const data = Buffer.alloc(stat.size)
        if ((await file.read(data)).bytesRead !== stat.size) throw Error('Incomplete asset')
        remaining -= stat.size
        files.set('/' + (folder ? 'assets/' : '') + name, data)
      } finally {
        await file.close()
      }
    }
  }
  if (!files.get('/index.html')?.length) throw Error('Missing index')
  if ((await lstat(join(dist, 'factory-renderer.json')).catch(() => undefined))?.isFile()) {
    files.set(
      '/index.html',
      Buffer.from(
        files
          .get('/index.html')!
          .toString()
          .replace('<head>', '<head><meta name="factory-server">'),
      ),
    )
  }
  return files
}

export function bundleWorkspace(
  files: Map<string, Buffer>,
  mode?: import('./qaWorkspace.ts').PreviewMode,
) {
  return files.get('/index.html')?.includes('<meta name="factory-server">')
    ? qaWorkspace(mode)
    : undefined
}

export async function mountBundle(
  page: Page,
  shell: string,
  files: Map<string, Buffer>,
  check: () => void,
  release: () => void,
  sharedWorkspace?: ReturnType<typeof qaWorkspace>,
) {
  page.setDefaultTimeout(4500)
  page.on('filechooser', () => {})
  page.on('download', (file) => void file.cancel().catch(() => {}))
  const workspace = sharedWorkspace ?? bundleWorkspace(files)
  if (workspace && !sharedWorkspace) page.once('close', workspace.close)
  const app = page.mainFrame()
  const validate = () => {
    check()
    if (page.url().split('#')[0] !== shell) {
      release()
      throw Error('Preview left the build.')
    }
  }
  page.on('framenavigated', (frame) => {
    if (frame !== app || frame.url().split('#')[0] !== shell) release()
  })
  await page.route(shell + '**', (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (
      workspace &&
      request.method() === 'POST' &&
      request.frame() === app &&
      path.startsWith('/api/')
    )
      return workspace.handle(route, path)
    const key = path === '/' ? '/index.html' : path
    const body = files.get(key)
    if (!body || request.method() !== 'GET' || request.frame() !== app) return route.abort()
    return route.fulfill({
      body,
      contentType: types[extname(key)],
      headers: {
        // React submit events need allow-forms. form-action still denies native
        // submissions and only the offline workspace handles API writes.
        'Content-Security-Policy':
          "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox allow-same-origin allow-scripts allow-forms",
        'X-Content-Type-Options': 'nosniff',
      },
    })
  })
  await page.goto(shell)
  validate()
  return { app, validate, body: page.locator('body') }
}
