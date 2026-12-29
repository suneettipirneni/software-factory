import { createServer } from 'vite'
import { resolve } from 'node:path'
import { startFactory } from './service.ts'

// Keep HMR on the same origin as the app. The runner still owns all API routes.
const host = '127.0.0.1'
const port = Number(process.env.FACTORY_PORT || 5173)
const origin = 'http://' + host + ':' + port
const backend = await startFactory(
  resolve(process.env.FACTORY_WORKSPACE || '.'),
  0,
  resolve('dist'),
  'codex',
  port,
)
try {
  const vite = await createServer({
    server: {
      host,
      port,
      strictPort: true,
      proxy: {
        '/api/': {
          target: backend.url,
          changeOrigin: true,
          bypass(req) {
            if (req.headers.origin !== origin || req.headers.host !== host + ':' + port) {
              return false
            }
            req.headers.origin = backend.url
          },
        },
      },
    },
    plugins: [
      {
        name: 'factory-local',
        transformIndexHtml: () => [
          { tag: 'meta', attrs: { name: 'factory-server', content: 'local' }, injectTo: 'head' },
        ],
      },
    ],
  })
  await vite.listen()
  vite.printUrls()
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => {
      backend.close()
      void vite.close()
    })
} catch (e) {
  backend.close()
  throw e
}
