import { basename } from 'node:path'
import { moveProjectKnowledge } from './production/learning.ts'
import { appPreview } from './production/appPreview.ts'
import { boardService } from './board.ts'
import { roomDecision } from './production/roomDecision.ts'
import { productionService } from './production/service.ts'
import { checkoutFingerprint } from './codex/checkoutFingerprint.ts'
import { checkoutOverride } from './db/checkoutOverride.ts'
import { checkoutOwner, journalIdentity } from './db/ownership.ts'
import { workspaceBackups } from './db/backups.ts'
import { identity } from './scopes.ts'
import { checkoutStore } from './db/checkoutStore.ts'
import { supervisor } from './codex/supervisor.ts'
import { createLoops } from './codex/loop.ts'
import { modelCatalog } from './codex/models.ts'
import { codebase } from './codebase.ts'
import { createPreview } from './browser.ts'

// Each checkout owns its journal, model process limits, goal loop and browser profile.
// Leaving the view disconnects the viewer, not the underlying process.
export function workspaceRuntime(
  id: string,
  { path: cwd, key }: { path: string; key: string },
  binary: string,
  dist: string,
  ports: () => number[],
) {
  const file = checkoutOverride(id, cwd, key)
  const storage = checkoutStore(cwd, key, dist, file)
  const preview = createPreview(ports)
  try {
    const journal = journalIdentity(storage.file)
    const check = () => {
      if (storage.file !== ':memory:' && journalIdentity(storage.file) !== journal)
        throw Error('The local database changed. Reopen the workspace.')
      if (identity(cwd) !== key)
        throw Error('The checkout changed. Reopen the project before starting another run.')
    }
    const sandboxApp = appPreview(cwd, (project) => storage.readProduction(project), check)
    const catalog = modelCatalog(cwd, binary)
    const board = boardService({ cwd, binary, storage, check, catalog })
    const runner = supervisor(cwd, binary, storage, preview, check, board)
    const loops = createLoops(storage, runner, {
      cwd,
      check,
      get checkout() {
        return key.includes(':git:') ? () => checkoutFingerprint(cwd, check) : undefined
      },
    })
    const production = productionService({
      channelReader: roomDecision,
      cwd,
      binary,
      storage,
      check,
      catalog,
      writing: runner.writing,
      boardIssue: board.issue,
    })
    let backups = workspaceBackups(storage.file, checkoutOwner(cwd, key), check)
    storage.tick()
    return {
      cwd,
      journal,
      check,
      storage,
      preview,
      sandboxApp,
      runner,
      loops,
      get backups() {
        return backups
      },
      adoptRepository(next: string) {
        if (!next.startsWith(key + ':git:') || identity(cwd) !== next)
          throw Error('Project changed during Git setup.')
        const previous = key
        storage.bindRepository(next)
        key = next
        backups = workspaceBackups(storage.file, checkoutOwner(cwd, key), check)
        catalog.invalidate()
        moveProjectKnowledge(cwd, previous, key)
      },
      catalog,
      production,
      board,
      source: codebase(cwd),
      pauseForShutdown() {
        check()
        production.pauseForShutdown()
        loops.pauseForShutdown()
        runner.pauseForShutdown()
      },
      resumeAfterShutdown() {
        check()
        const project = 'local/' + basename(cwd)
        loops.resumeAfterShutdown(project)
        const resumed = runner.resumeAfterShutdown(project)
        production.resumeAfterShutdown()
        return resumed.length
      },
      close() {
        board.close()
        production.close()
        loops.close()
        runner.close()
        sandboxApp.close()
        preview.close()
        storage.close()
      },
    }
  } catch (error) {
    storage.close()
    throw error
  }
}
