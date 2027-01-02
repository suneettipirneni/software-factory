import { execFileSync } from 'node:child_process'
import { defineConfig, type Plugin } from 'vite'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  describeAsset,
  publicFiles,
  rendererManifest,
  validateRenderer,
} from './server/renderer.ts'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'
// Derive digests from this build's output, never from a directory listing
// that could include stale chunks or unrelated workspace files.
function rendererIndex(): Plugin {
  return {
    name: 'factory-renderer-index',
    apply: 'build',
    enforce: 'post',
    async writeBundle(options, bundle) {
      const dir = options.dir!
      const rows = Object.values(bundle).map((file) => {
        const source = file.type === 'chunk' ? file.code : file.source
        return describeAsset(
          file.fileName,
          typeof source === 'string' ? Buffer.from(source) : source,
        )
      })
      for (const name of publicFiles)
        rows.push(describeAsset(name, await readFile(join(dir, name))))
      await writeFile(join(dir, rendererManifest), JSON.stringify(validateRenderer(rows)))
    },
  }
}

function revision() {
  try {
    return execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim()
  } catch {
    return ''
  }
}

export default defineConfig({
  define: { 'import.meta.env.FACTORY_REVISION': JSON.stringify(revision()) },
  plugins: [react(), tailwindcss(), rendererIndex()],
  server: {
    watch: { ignored: ['**/release/**', '**/test-results/**', '**/playwright-report/**'] },
  },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Keep shared icons together and cache Three independently of scene edits.
          groups: [
            {
              name: 'icons',
              test: /node_modules\/lucide-react\//,
              includeDependenciesRecursively: false,
            },
            // Only modules already required on first paint belong here.
            // Group shared entry dependencies without pulling in lazy views.
            { name: 'shell', tags: ['$initial'], maxSize: 1250000 },
            { name: 'three-core', test: /node_modules\/three\/build\/three\.core\.js$/ },
          ],
          inlineChunks: { maxSize: 6000 },
        },
      },
    },
  },
})
