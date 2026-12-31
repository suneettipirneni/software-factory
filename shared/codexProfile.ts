// The login token binds both the checkout and the server-selected profile.
// Never accept a directory or a login command from the other process.
export function profileDirectory(id: unknown) {
  if (typeof id !== 'string') return
  if (/^[a-f0-9]{24}$/.test(id)) return id
  if (/^app-[a-f0-9]{24}$/.test(id)) return 'app'
}

// Terminal commands must only use a known launcher, never CLI output.
export const desktopCodex = [
  '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
  '/Applications/Codex.app/Contents/Resources/codex',
  '/opt/homebrew/bin/codex',
  '/usr/local/bin/codex',
]
