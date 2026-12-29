import type { TeamDeliveryPin } from '../../shared/teamDeliveries'
import { useLayoutEffect, useReducer, useRef } from 'react'
import { flushWrites, request, switchWorkspace, workspaceId } from '../workspace/storage'
import {
  checkedStatus,
  checkedTeamStatus,
  historyTransition,
  readTeamDeliveries,
  readDeliveries,
} from './deliveryHistoryFlow'
import { DeliveryHistoryView } from './DeliveryHistoryView'

type Props =
  | { goal: string; head: string; revision?: string; team?: never; disabled?: never }
  | { team: TeamDeliveryPin; disabled?: boolean }
export function DeliveryHistory(props: Props) {
  const { team, disabled } = props
  const endpoint = team ? 'team-deliveries' : 'delivery-history'
  const [state, send] = useReducer(historyTransition, { phase: 'closed' })
  const active = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => active.current?.abort(), [])
  function close() {
    active.current?.abort()
    active.current = null
    send({ type: 'close' })
  }
  async function run(
    event: { type: 'show' | 'refresh' } | { type: 'open' | 'check'; attempt: string },
  ) {
    if (active.current) return
    const next = historyTransition(state, event)
    if (next === state) return
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    send(event)
    try {
      const pin = team ?? { goal: props.goal, head: props.head }
      if (team) await flushWrites()
      if (signal.aborted) return
      if (next.phase === 'loading') {
        const raw = await request(endpoint, { ...pin, action: 'list' }, signal)
        if (!signal.aborted)
          send({
            type: 'received',
            rows: team
              ? readTeamDeliveries(team, workspaceId, raw)
              : readDeliveries({ goal: props.goal, head: props.head, source: workspaceId }, raw),
          })
        return
      }
      if (!('rows' in next)) return
      const row = next.rows.find((r) => r.attempt === next.active)
      if (!row || !('target' in row)) throw Error('Choose a recorded worktree.')
      if (!team && next.phase === 'opening') await flushWrites()
      if (signal.aborted) return
      const { attempt, updated } = row
      const raw = await request(endpoint, { ...pin, action: 'check', attempt, updated }, signal)
      if (signal.aborted) return
      const status = team ? checkedTeamStatus(team, row, raw) : checkedStatus(row, raw)
      if (next.phase === 'opening' && status !== 'unavailable') {
        await switchWorkspace(row.target, () => !signal.aborted, { tree: 'staged' })
        return
      }
      send({ type: 'checked', attempt, status })
    } catch (error) {
      if (!signal.aborted)
        send({
          type: 'failed',
          invalidate: !!team,
          message: error instanceof Error ? error.message : 'History unavailable.',
        })
    } finally {
      if (active.current === controller) active.current = null
    }
  }
  return (
    <DeliveryHistoryView
      state={state}
      revision={team ? team.revision : props.revision}
      team={!!team}
      disabled={disabled}
      show={() => void run({ type: 'show' })}
      close={close}
      refresh={() => void run({ type: 'refresh' })}
      inspect={(attempt) => void run({ type: 'check', attempt })}
      open={(attempt) => void run({ type: 'open', attempt })}
    />
  )
}
