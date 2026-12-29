import { validRevision, type UpdateStatus } from '../shared/appUpdate.ts'
import type { buildFactory } from './sourceBuild.ts'

type Prepared = Awaited<ReturnType<typeof buildFactory>>
type Options = {
  build: typeof buildFactory
  current: string
  confirm: (message: string, detail: string, action: string) => boolean
  restart: (commit: () => void) => Promise<void>
}

export function desktopUpdates({ build, current, confirm, restart }: Options) {
  let status: UpdateStatus = { phase: 'idle' }
  let prepared: Prepared | undefined
  const message = (error: unknown) => (error instanceof Error ? error.message : 'Update failed.')
  function request(action: unknown, sha: unknown) {
    if (action === 'status') return status
    if (!validRevision(sha) || status.phase === 'installing' || status.phase === 'building')
      return status
    if (action === 'build' && !prepared) {
      if (
        !confirm(
          'Build Factory from GitHub?',
          'This runs unsigned source and dependencies from suneettipirneni/software-factory on this Mac.\n\nCommit ' +
            sha +
            '\n\nFactory will ask again before replacing the app.',
          'Build update',
        )
      )
        return status
      status = { phase: 'building', sha, step: 'Confirm update' }
      void build(current, sha, (step) => {
        status = { phase: 'building', sha, step }
      }).then(
        (result) => {
          prepared = result
          status = { phase: 'ready', sha }
        },
        (error) => {
          const stage = status.phase === 'building' ? status.step : 'Build'
          status = { phase: 'failed', sha, error: stage + ' · ' + message(error) }
        },
      )
    } else if (action === 'install' && prepared && status.phase === 'ready' && status.sha === sha) {
      const target = prepared
      if (
        !confirm(
          'Install and restart Factory?',
          'Save and close this workspace, then install ' +
            sha +
            '.\n\nYour previous app will remain at\n' +
            target.backup,
          'Install and restart',
        )
      )
        return status
      status = { phase: 'installing', sha }
      void restart(() => {
        target.install()
        prepared = undefined
      }).catch((error) => {
        status = { phase: 'ready', sha, error: message(error) }
      })
    }
    return status
  }
  return {
    request,
    busy: () => status.phase === 'building' || status.phase === 'installing',
    dispose: () => prepared?.discard(),
  }
}
