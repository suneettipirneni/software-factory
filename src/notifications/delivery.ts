import { z } from 'zod'
import { titles, type Signal } from './signals.ts'
import { threadKey } from '../team/following.ts'

export const preferences = z.object({
  level: z.enum(['important', 'all', 'off']),
  preview: z.boolean(),
  pausedUntil: z.number().nonnegative(),
  muted: z.array(z.string()).max(300),
})
export type Preferences = z.infer<typeof preferences>
export const defaults: Preferences = {
  level: 'important',
  preview: true,
  pausedUntil: 0,
  muted: [],
}
const receipt = z.object({
  key: z.string(),
  kind: z.enum(Object.keys(titles) as (keyof typeof titles)[]),
  post: z.string(),
  channel: z.string(),
  created: z.number(),
  at: z.number(),
})
export const journal = z.array(receipt).max(150)
export type Receipt = z.infer<typeof receipt>

export function thread(signal: Signal) {
  return threadKey(signal.post.channel, signal.post.parent ?? signal.post.id)
}
export function allowed(signal: Signal, options: Preferences, now: number) {
  if (
    signal.answered ||
    options.level === 'off' ||
    options.pausedUntil > now ||
    options.muted.includes(thread(signal))
  )
    return false
  if (!signal.unread && !signal.request && !signal.decision) return false
  return options.level === 'all' || signal.important
}
export function combine(current: Receipt[], incoming: Receipt[]) {
  const seen = new Map<string, Receipt>()
  for (const item of [...current, ...incoming]) {
    const prior = seen.get(item.key)
    if (!prior || item.at < prior.at) seen.set(item.key, item)
  }
  return [...seen.values()].sort((a, b) => b.at - a.at).slice(0, 150)
}

type State = {
  phase: 'starting' | 'watching'
  known: Set<string>
  history: Receipt[]
  waiting: string[]
  visible: string[]
  held?: string
}
export function start(history: Receipt[]): State {
  return {
    phase: 'starting',
    known: new Set(history.map((h) => h.key)),
    history,
    waiting: [],
    visible: [],
  }
}
type Event =
  | {
      type: 'observe'
      signals: Map<string, Signal>
      now: number
      options: Preferences
      quiet: boolean
    }
  | { type: 'sync'; history: Receipt[] }
  | { type: 'show'; keys: string[]; reading: Set<string>; signals: Map<string, Signal> }
  | { type: 'hold' | 'release' | 'dismiss'; key: string }

export function foreground(state: State) {
  return state.held ?? state.visible[0]
}

const priority = { blocked: 0, question: 1, review: 2, direct: 3, reply: 4, update: 5 }
// An observation is a complete inbox snapshot. Arrivals wait for Team's
// viewport read receipts before surfacing. A queue drains into one toast.
export function transition(state: State, event: Event): State {
  switch (event.type) {
    case 'sync': {
      const known = new Set(state.known)
      for (const h of event.history) known.add(h.key)
      return { ...state, known, history: combine(state.history, event.history) }
    }
    case 'hold':
      return foreground(state) === event.key ? { ...state, held: event.key } : state
    case 'release':
      return state.held === event.key ? { ...state, held: undefined } : state
    case 'dismiss':
      if (foreground(state) !== event.key) return state
      // A higher-priority arrival queued during keyboard or pointer use
      // has never been shown. Dismissing the old toast cannot dismiss it.
      return {
        ...state,
        held: undefined,
        visible: state.visible.slice(0, state.visible.indexOf(event.key)),
      }
    case 'show': {
      if (!event.keys.length || event.keys.some((k) => !state.waiting.includes(k))) return state
      const visible = [...state.visible, ...event.keys].filter(
        (k) => !event.reading.has(k) && event.signals.has(k),
      )
      visible.sort(
        (a, b) => priority[event.signals.get(a)!.kind] - priority[event.signals.get(b)!.kind],
      )
      return {
        ...state,
        waiting: state.waiting.filter((k) => !event.keys.includes(k)),
        visible,
        held: state.held && visible.includes(state.held) ? state.held : undefined,
      }
    }
    case 'observe': {
      const { signals, options, now, quiet } = event
      const fresh: Receipt[] = []
      const next: string[] = []
      for (const s of signals.values()) {
        if (state.known.has(s.key)) continue
        const { key, kind, post } = s
        const initial = state.phase === 'starting'
        fresh.push({
          key,
          kind,
          post: post.id,
          channel: post.channel,
          created: post.created,
          at: initial ? Math.min(post.created, now) : now,
        })
        if (!initial && !quiet && allowed(s, options, now)) next.push(key)
      }
      const retain = (key: string) => {
        const live = signals.get(key)
        return !quiet && !!live && allowed(live, options, now)
      }
      const waiting = [...state.waiting.filter(retain), ...next]
      const visible = state.visible.filter(retain)
      if (
        !fresh.length &&
        state.phase === 'watching' &&
        waiting.length === state.waiting.length &&
        visible.length === state.visible.length
      )
        return state
      const history = fresh.length ? combine(fresh, state.history) : state.history
      const known = new Set([...signals.keys(), ...history.map((r) => r.key)])
      const held = state.held && visible.includes(state.held) ? state.held : undefined
      return { phase: 'watching', known, waiting, visible, history, held }
    }
  }
}
