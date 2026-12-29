import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'
export default defineConfig({
  plugins: [react(), tailwindcss()],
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
            { name: 'three-core', test: /node_modules\/three\/build\/three\.core\.js$/ },
          ],
          inlineChunks: { maxSize: 6000 },
        },
      },
    },
  },
})
