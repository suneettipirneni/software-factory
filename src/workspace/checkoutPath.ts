import type { Checkout } from '../../shared/scopes.ts'

// Compare against all checkouts so filtering never changes a repository's label.
export function distinctCheckoutPath(item: Checkout, choices: Checkout[]) {
  const peers = choices.filter((other) => other.id !== item.id && other.name === item.name)
  if (!peers.length) return
  const separator = item.path.startsWith('/') ? '/' : '\\'
  const parts = item.path.split(separator)
  for (let start = parts.length - 2; start > 0; start--) {
    const tail = separator + parts.slice(start).join(separator)
    if (!peers.some((peer) => peer.path.endsWith(tail))) return '…' + tail
  }
  return item.path
}
