import { startFactory } from './service.ts'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const cwd = resolve(process.argv[2] || '.')
const app = await startFactory(
  cwd,
  Number(process.env.FACTORY_PORT || 5173),
  fileURLToPath(new URL('../dist', import.meta.url)),
)
console.log('Factory at ' + app.url + ' · ' + app.version + ' · ' + cwd)
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close())
