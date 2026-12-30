// The login token binds both the checkout and the server-selected profile.
// Never accept a directory or a login command from the other process.
export function profileDirectory(id: unknown) {
  if (typeof id !== 'string') return
  if (/^[a-f0-9]{24}$/.test(id)) return id
  if (/^app-[a-f0-9]{24}$/.test(id)) return 'app'
}
