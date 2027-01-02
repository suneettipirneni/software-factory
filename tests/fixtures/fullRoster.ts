import { openLibrary } from '../../src/workspace/agentProfiles'
import { test as base } from './workspace'

// The office tests exercise the entire catalog, including overflow seats.
// Seed only those suites. First-run coverage still uses the detected team.
export const fullRoster = openLibrary(undefined, 'office')
export const test = base.extend<{ seedOffice: void }>({
  seedOffice: [
    async ({ request, baseURL }, use) => {
      if (!baseURL || new URL(baseURL).hostname !== '127.0.0.1')
        throw Error('A local test workspace is required.')
      const saved = await request.post('/api/state', {
        headers: { Origin: new URL(baseURL).origin, 'X-Factory': '1' },
        data: { key: 'library', value: fullRoster },
      })
      if (!saved.ok()) throw Error('Unable to seed full office roster: ' + (await saved.text()))
      await use()
    },
    { auto: true },
  ],
})
