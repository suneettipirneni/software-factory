import { spawnSync } from 'node:child_process'
import { lstatSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { gitEnvironment } from '../gitRuntime.ts'

export function inspectCheckout(cwd: string) {
  const folder = '“' + basename(cwd) + '”'
  const marker = lstatSync(join(cwd, '.git'), { throwIfNoEntry: false })
  const result = spawnSync(
    'git',
    [
      '--no-replace-objects',
      '-c',
      'core.fsmonitor=false',
      '-c',
      'core.hooksPath=/dev/null',
      'rev-parse',
      '--verify',
      '--quiet',
      'HEAD^{commit}',
    ],
    {
      cwd,
      encoding: 'utf8',
      timeout: 15000,
      killSignal: 'SIGKILL',
      env: {
        ...gitEnvironment(),
        GIT_OPTIONAL_LOCKS: '0',
        GIT_ALLOW_PROTOCOL: '',
        GIT_CEILING_DIRECTORIES: dirname(cwd),
      },
    },
  )
  const commit = result.stdout?.trim()
  if (marker && result.status === 0 && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit))
    return { phase: 'ready' as const, commit }
  const blocked = (reason: string) => ({ phase: 'blocked' as const, reason })
  const message = result.stderr || ''
  const code = (result.error as NodeJS.ErrnoException | undefined)?.code
  if (code === 'ETIMEDOUT')
    return blocked(
      'Git timed out while reading ' + folder + '. Check that the checkout is available locally.',
    )
  if (code === 'ENOENT' || /xcrun|developer (?:tools|path)|xcode.*license/i.test(message))
    return blocked(
      'Factory could not run Git for ' +
        folder +
        '. Check your Git installation or Command Line Tools.',
    )
  if (/dubious ownership|unsafe repository/i.test(message))
    return blocked(
      'Git rejected the ownership of ' + folder + '. Open a checkout owned by your account.',
    )
  if (
    code === 'EACCES' ||
    code === 'EPERM' ||
    /permission denied|operation not permitted/i.test(message)
  )
    return blocked('Git cannot access ' + folder + '. Check Factory’s folder permissions.')
  if (!marker && /not a git repository/i.test(message)) {
    if (
      cwd === homedir() ||
      dirname(cwd) === cwd ||
      ['HEAD', 'objects', 'refs'].every((name) =>
        lstatSync(join(cwd, name), { throwIfNoEntry: false }),
      )
    )
      return blocked('Open a project folder to start work.')
    for (let parent = dirname(cwd); parent !== dirname(parent); parent = dirname(parent)) {
      if (lstatSync(join(parent, '.git'), { throwIfNoEntry: false }))
        return blocked(
          'This is a subfolder of “' +
            basename(parent) +
            '”. Open that repository root to start work.',
        )
    }
    return {
      phase: 'missing' as const,
      folder: basename(cwd),
      reason: folder + ' needs a first Git commit so the team can work on a separate copy.',
    }
  }
  if (result.status === 1 && !message.trim())
    return blocked(
      'Git found no commit on the current branch in ' +
        folder +
        '. Choose a committed branch or create the first commit.',
    )
  if (/unsupported|unknown repository extension|repository version/i.test(message))
    return blocked(
      'The installed Git cannot read the repository format in ' +
        folder +
        '. Update Git and check again.',
    )
  return blocked(
    'Git could not read HEAD in ' + folder + '. Check the branch and repository configuration.',
  )
}

export function currentCommit(cwd: string) {
  const checkout = inspectCheckout(cwd)
  if (checkout.phase !== 'ready') throw Error(checkout.reason)
  return checkout.commit
}
