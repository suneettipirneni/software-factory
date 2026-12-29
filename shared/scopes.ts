export type Checkout = {
  id: string
  path: string
  name: string
  branch?: string
  head?: string
  locked?: boolean
  main: boolean
  root: boolean
  active?: number
}
export type TransferResult = { phase: 'staged' } | { phase: 'incomplete'; message: string }
export type ScopeList = { selected: string; choices: Checkout[]; transfer?: TransferResult }
export type RootInfo = { rootPin: string }

type Binding =
  | { phase: 'unbound' }
  | { phase: 'binding'; pending: Promise<string> }
  | { phase: 'pinned'; pin: string }

// Once a page has a pin, even a failed request must retry with that same pin.
// Only a fresh navigation without a pin can bind to a different runner.
export function rootBinding(saved: string | null) {
  let state: Binding = saved === null ? { phase: 'unbound' } : { phase: 'pinned', pin: saved }
  function pin() {
    if (state.phase !== 'pinned' || !/^[a-f0-9]{24}$/.test(state.pin))
      throw Error('Invalid workspace identity. Reopen Factory in a new tab.')
    return state.pin
  }
  async function bind(discover: () => Promise<RootInfo>) {
    if (state.phase === 'pinned') return pin()
    if (state.phase === 'binding') return state.pending
    const pending = Promise.resolve()
      .then(discover)
      .then(({ rootPin }) => {
        if (typeof rootPin !== 'string' || !/^[a-f0-9]{24}$/.test(rootPin))
          throw Error('Runner did not provide a workspace identity.')
        state = { phase: 'pinned', pin: rootPin }
        return rootPin
      })
      .catch((error) => {
        state = { phase: 'unbound' }
        throw error
      })
    state = { phase: 'binding', pending }
    return pending
  }
  return { bind, pin }
}

export type CheckoutStatus = {
  id: string
  branch: string
  head: string | null
  locked: boolean
  staged: number
  unstaged: number
  untracked: number
  conflicts: number
  tracking:
    | { phase: 'unavailable'; upstream?: string }
    | { phase: 'tracked'; upstream: string; ahead: number; behind: number }
}
