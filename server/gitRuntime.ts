import { delimiter, isAbsolute } from 'node:path'

// Finder launches don't read shell startup files. Prefer installed Git over
// Apple's developer-tools launcher when the desktop PATH only has system bins.
// Never search the checkout via an empty or relative PATH component.
export function gitPath(path = process.env.PATH, platform = process.platform) {
  const dirs = (path ?? '').split(delimiter).filter((dir) => isAbsolute(dir))
  if (platform === 'darwin') {
    const index = dirs.findIndex((dir) => dir === '/usr/bin' || dir === '/bin')
    dirs.splice(
      index < 0 ? dirs.length : index,
      0,
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/opt/local/bin',
    )
    dirs.push('/usr/bin', '/bin', '/usr/sbin', '/sbin')
  }
  return dirs.length
    ? [...new Set(dirs)].join(delimiter)
    : platform === 'win32'
      ? 'NUL'
      : '/usr/bin:/bin'
}

export function gitEnvironment() {
  return {
    PATH: gitPath(),
    SystemRoot: process.env.SystemRoot,
    TMPDIR: process.env.TMPDIR,
    LC_ALL: 'C',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
    GIT_NO_LAZY_FETCH: '1',
    GIT_TERMINAL_PROMPT: '0',
  }
}
