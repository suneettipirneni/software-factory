import { type Stats, lstatSync, mkdirSync, readdirSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { checkoutId, identity } from '../scopes.ts'

// Bind requests to this checkout even when the CLI home is shared.
// Never seed the directory with desktop credentials, config, or rollouts.
export function profileId(cwd: string) {
  const path = realpathSync(cwd)
  const key = identity(path)
  if (!key) throw Error('Cannot identify the checkout for Codex.')
  return checkoutId(path, key)
}

const failure =
  'Cannot open the private Codex profile. Check Factory storage permissions and links.'
type ProfileMode = 'app' | 'checkout' | 'automatic'
function profileMode(setting: string | undefined): ProfileMode {
  if (setting === undefined) return 'automatic'
  // An unknown override must never silently enable sharing.
  return setting === 'app' ? 'app' : 'checkout'
}

function privateHome(home: string, checkout: string, mode: ProfileMode) {
  let dir = realpathSync(home)
  function enter(name: string) {
    dir = join(dir, name)
    try {
      mkdirSync(dir, { mode: 0o700 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw Error(failure)
    }
    const stat = lstatSync(dir)
    validateDirectory(stat, name)
  }
  function validateDirectory(stat: Stats, name: string) {
    if (
      !stat.isDirectory() ||
      (process.getuid && (stat.uid !== process.getuid() || stat.mode & 0o022))
    )
      throw Error(failure)
    if (name !== '.software-factory' && process.getuid && stat.mode & 0o077) throw Error(failure)
  }
  enter('.software-factory')
  enter('codex')
  let shared = mode === 'app'
  if (mode === 'automatic') {
    // Older availability checks created empty checkout homes before login.
    // Preserve populated profiles, including sessions and custom CLI settings.
    const previous = join(dir, checkout)
    const stat = lstatSync(previous, { throwIfNoEntry: false })
    if (stat) validateDirectory(stat, checkout)
    try {
      shared = !stat || readdirSync(previous).length === 0
    } catch {
      throw Error(failure)
    }
  }
  enter(shared ? 'app' : checkout)
  for (const file of [
    'auth.json',
    'config.toml',
    'sessions',
    'archived_sessions',
    'history.jsonl',
    'skills',
    'memories',
  ]) {
    if (lstatSync(join(dir, file), { throwIfNoEntry: false })?.isSymbolicLink())
      throw Error(failure)
  }
  return { dir, shared }
}

export function codexProfile(cwd: string, home = homedir(), inherited = process.env) {
  const checkout = profileId(cwd)
  const { dir, shared } = privateHome(home, checkout, profileMode(inherited.FACTORY_CODEX_PROFILE))
  const env: NodeJS.ProcessEnv = {}
  // Keep host tools and certificates available without inheriting the parent
  // Codex session, API keys, connected services, or Factory database settings.
  for (const [key, value] of Object.entries(inherited)) {
    if (
      /^(PATH|USER|LOGNAME|SHELL|LANG|LC_.*|TERM|TMPDIR|TMP|TEMP|SystemRoot|ComSpec|PATHEXT|USERPROFILE|APPDATA|LOCALAPPDATA|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS|HTTPS?_PROXY|NO_PROXY|ALL_PROXY)$/i.test(
        key,
      )
    )
      env[key] = value
  }
  return {
    id: shared ? 'app-' + checkout : checkout,
    env: { ...env, HOME: home, CODEX_HOME: dir, CODEX_SQLITE_HOME: dir },
  }
}

export function codexEnvironment(cwd: string, home = homedir(), inherited = process.env) {
  return codexProfile(cwd, home, inherited).env
}
