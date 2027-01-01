import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react'
import type { z } from 'zod'
import { readPoint } from '../team/channelRead'
import type { Inbox } from '../team/Inbox'
import { connected, headers, workspaceId } from '../workspace/storage'
import {
  combine,
  defaults,
  foreground,
  journal,
  preferences,
  start,
  transition,
  type Preferences,
  type Receipt,
} from './delivery'
import { questionKey, signals, type Signal } from './signals'

function read<T>(key: string, schema: z.ZodType<T>, fallback: T) {
  try {
    const value = schema.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null'))
    if (value.success) return value.data
  } catch {
    /* Storage may be unavailable in private windows. */
  }
  return fallback
}

function visible(signal: Signal) {
  if (document.visibilityState !== 'visible' || !document.hasFocus()) return false
  const rows = document.querySelectorAll<HTMLElement>(
    '.team-timeline [data-message-id="' + CSS.escape(signal.post.id) + '"]',
  )
  for (const row of rows) {
    const bounds = row.getBoundingClientRect()
    const y = readPoint(document.documentElement.getBoundingClientRect(), bounds)
    if (y === undefined) continue
    const hit = document.elementFromPoint(bounds.left + bounds.width / 2, y)
    if (row.contains(hit)) return true
  }
  return false
}

// ProjectInbox is keyed by repo. Nothing from one checkout should be
// delivered after navigating to another one, even on a delayed timer.
export function useNotifications(inbox: Inbox, quiet: boolean, ready: boolean) {
  const prefix =
    'factory.alerts.v1.' +
    JSON.stringify([connected ? headers['X-Factory-Root'] : 'offline', workspaceId, inbox.repo])
  const settingsKey = prefix + '.settings'
  const logKey = prefix + '.history'
  const [options, configure] = useState(() => read(settingsKey, preferences, defaults))
  const [state, set] = useState(() => start(read(logKey, journal, [])))
  const [limited, limit] = useState(false)
  const [now, tick] = useState(Date.now)
  const paused = options.pausedUntil > now
  const [loaded, setLoaded] = useState(ready)
  if (!loaded && ready) setLoaded(true)
  const { repo, rows, unread, updates, following, relays } = inbox
  const actions = inbox.actions.length ? inbox.actions : undefined
  const requests = inbox.comparisons.requests.length ? inbox.comparisons.requests : undefined
  const current = useMemo(
    () =>
      signals({
        repo,
        rows,
        unread,
        updates,
        following,
        relays,
        actions: actions ?? [],
        comparisons: { requests: requests ?? [] },
      }),
    [repo, rows, unread, updates, following, relays, actions, requests],
  )
  const next = transition(state, {
    type: 'observe',
    signals: current,
    now: Date.now(),
    options,
    quiet: quiet || !loaded,
  })
  if (next !== state) set(next)

  function persist(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      limit(true)
    }
  }
  function change(patch: Partial<Preferences>) {
    const changed = { ...read(settingsKey, preferences, options), ...patch }
    configure(changed)
    tick(Date.now())
    persist(settingsKey, changed)
  }
  function mute(key: string) {
    const { muted } = read(settingsKey, preferences, options)
    change({
      muted: muted.includes(key) ? muted.filter((v) => v !== key) : [...muted, key].slice(-300),
    })
  }
  useEffect(() => {
    if (!state.history.length) return
    const merged = combine(state.history, read(logKey, journal, []))
    persist(logKey, merged)
  }, [state.history, logKey])
  useEffect(() => {
    function sync(e: StorageEvent) {
      if (e.key === settingsKey) {
        configure(read(settingsKey, preferences, defaults))
        tick(Date.now())
      }
      if (e.key === logKey) {
        const history = read(logKey, journal, [])
        set((last) =>
          history.every((h) => last.known.has(h.key))
            ? last
            : transition(last, { type: 'sync', history }),
        )
      }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [settingsKey, logKey])
  useEffect(() => {
    if (!paused) return
    const timer = window.setTimeout(
      () => tick(Date.now()),
      Math.min(86400000, Math.max(0, options.pausedUntil - Date.now())),
    )
    return () => clearTimeout(timer)
  }, [options.pausedUntil, paused, now])

  const showLatest = useEffectEvent((head: string) => {
    const keys = state.waiting
    if (keys[0] !== head || document.visibilityState !== 'visible') return
    const reading = new Set(
      [...keys, ...state.visible].filter((k) => {
        const signal = current.get(k)
        return !signal || visible(signal)
      }),
    )
    set((last) => transition(last, { type: 'show', keys, reading, signals: current }))
  })
  const head = state.waiting[0]
  useEffect(() => {
    if (!head) return
    const showPending = () => showLatest(head)
    const timer = window.setTimeout(showPending, 850)
    document.addEventListener('visibilitychange', showPending)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', showPending)
    }
  }, [head])
  const latest = current.get(foreground(state))
  const hold = useCallback((key: string, active: boolean) => {
    set((last) => transition(last, { type: active ? 'hold' : 'release', key }))
  }, [])
  function dismiss(key: string) {
    set((last) => transition(last, { type: 'dismiss', key }))
  }
  function history() {
    const rows = new Map(
      inbox.rows
        .filter((row) => !inbox.relays.echoes.has(row))
        .map((p) => [JSON.stringify([p.id, p.channel, p.created]), p]),
    )
    // The source post for a decision may just say “Yes, go ahead”. Match
    // resolved questions to the ticket's actual clarification transcript.
    const answered = new Map<string, string>()
    for (const [source, links] of inbox.comparisons.byMessage) {
      for (const { ticket } of links) {
        for (const { question } of ticket.clarifications ?? []) {
          answered.set(questionKey(source, ticket.id, question), question)
        }
      }
    }
    return state.history.flatMap((entry: Receipt) => {
      const post = rows.get(JSON.stringify([entry.post, entry.channel, entry.created]))
      return post
        ? [{ entry, post, live: current.get(entry.key), question: answered.get(entry.key) }]
        : []
    })
  }
  return {
    options,
    change,
    mute,
    paused,
    limited,
    latest,
    history,
    dismiss,
    hold,
    more: state.visible.length - 1,
  }
}
export type Notifications = ReturnType<typeof useNotifications>
