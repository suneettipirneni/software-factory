import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 60000,
  use: {
    actionTimeout: 6500,
    baseURL: 'http://127.0.0.1:5194',
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command:
      'pnpm run build && test -x tests/fixtures/codex && PATH="$PWD/tests/fixtures:$PATH" FACTORY_DB=:memory: FACTORY_PORT=5194 node --experimental-strip-types server/factory.ts',
    url: 'http://127.0.0.1:5194',
  },
})
