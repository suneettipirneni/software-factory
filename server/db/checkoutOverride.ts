import { checkoutId } from '../scopes.ts'
// Child journals predate repository binding and use the directory-only ID.
export function checkoutOverride(id: string, cwd: string, key: string) {
  const db = process.env.FACTORY_DB
  return db && id !== 'root' && db !== ':memory:'
    ? db + '.' + checkoutId(cwd, key.split(':git:')[0])
    : db
}
