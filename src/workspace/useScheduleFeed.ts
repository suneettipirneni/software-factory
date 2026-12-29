import { useEffect, useEffectEvent, useState } from 'react'
import { schedulePageSize, type ScheduledTicket } from '../../shared/contracts'
import { connected, request } from './storage'

export type ScheduleFeed = 'local' | 'loading' | 'catching-up' | 'current' | 'retrying'

// One reader for both queue insertion and schedule advancement. Only advance
// the cursor after delivery, and never start a second poll while one is pending.
export function useScheduleFeed(deliver: (rows: ScheduledTicket[]) => void) {
  const [phase, setPhase] = useState<ScheduleFeed>(connected ? 'loading' : 'local')
  const receive = useEffectEvent(deliver)
  useEffect(() => {
    if (!connected) return
    let cancelled = false
    let after = 0
    let timer: number
    async function poll() {
      try {
        const rows = await request<ScheduledTicket[]>('scheduled', { after })
        if (cancelled) return
        if (rows.length) {
          receive(rows)
          after = -rows[rows.length - 1].id
        }
        const more = rows.length === schedulePageSize
        setPhase(more ? 'catching-up' : 'current')
        timer = window.setTimeout(poll, more ? 0 : 10000)
      } catch {
        if (cancelled) return
        setPhase('retrying')
        timer = window.setTimeout(poll, 5000)
      }
    }
    void poll()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [])
  return phase
}
