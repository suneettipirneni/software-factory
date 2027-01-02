import { randomUUID } from 'node:crypto'
import type { Ticket, WorkUpdate } from '../../shared/production/contracts.ts'
import type { QaFrame } from './browser.ts'

type Frame = QaFrame & { candidate: 0 | 1; live: boolean }
type Shot = {
  id: string
  row: WorkUpdate
  owner?: string
  finding?: WorkUpdate
  viewed?: WorkUpdate
  frame: Frame
  comparison: boolean
}
type Feed = {
  viewed: (agent: string) => void
  capture: (row: WorkUpdate, viewed?: WorkUpdate) => void
  image: (row: WorkUpdate, builder?: string) => string | undefined
}
const feeds = new WeakMap<Ticket, Feed>()
export const issueScreens = (ticket: Ticket) => feeds.get(ticket)

// This shelf belongs to a single open project. Only isolated app renders
// can enter it. The chat journal never stores pixels, paths or browser logs.
export function screenShelf() {
  const shots = new Map<string, Shot>()
  let bytes = 0
  let sequence = 0
  const current = (ticket: Ticket, row: WorkUpdate, shot: Shot) =>
    shot.id === ticket.id &&
    shot.row.seq === row.seq &&
    shot.row.agent === row.agent &&
    shot.row.at === row.at &&
    shot.row.text === row.text &&
    shot.row.kind === row.kind
  function bind(
    ticket: Ticket,
    latest: (agent: string) => { frame: Frame; comparison: boolean } | undefined,
  ) {
    const generation = ticket.startRevision
    feeds.set(ticket, {
      viewed: (agent) => viewed(ticket, agent),
      capture(row, viewed) {
        if (ticket.startRevision !== generation || (!viewed && row.kind !== 'finding')) return
        const source = latest(row.agent)
        if (!source?.frame.live) return
        const { frame, comparison } = source
        if (!frame.image || frame.image.length > 2_000_000) return
        const owner = ticket.crew?.builders[frame.candidate]?.id
        for (const shot of Array.from(shots.values()).reverse())
          if (
            shot.owner === owner &&
            ticket.worklog?.some((anchor) => current(ticket, anchor, shot)) &&
            shot.id === ticket.id &&
            shot.row.agent === row.agent &&
            shot.frame.image === frame.image &&
            shot.frame.candidate === frame.candidate &&
            (viewed ? shot.viewed && shot.row.seq === row.seq : true)
          ) {
            if (!viewed && !shot.finding && shot.viewed) shot.finding = { ...row }
            return
          }
        const size = frame.image.length
        while (shots.size >= 16 || bytes + size > 12_000_000) {
          const first = shots.entries().next().value
          if (!first) return
          bytes -= first[1].frame.image.length
          shots.delete(first[0])
        }
        bytes += size
        shots.set(randomUUID(), {
          id: ticket.id,
          owner,
          row: { ...row },
          viewed,
          comparison,
          frame: {
            image: frame.image,
            width: frame.width,
            height: frame.height,
            actions: [],
            candidate: frame.candidate,
            live: false,
          },
        })
      },
      image(row, builder) {
        if (
          ticket.startRevision !== generation ||
          !ticket.worklog?.some(
            (r) =>
              r.seq === row.seq &&
              r.at === row.at &&
              r.text === row.text &&
              r.agent === row.agent &&
              r.kind === 'finding',
          )
        )
          return
        for (const shot of shots.values()) {
          // The assignment must match both at capture and at read. A new
          // staffing decision must not expose another builder's comparison.
          if (
            builder !== undefined &&
            (shot.owner !== builder || ticket.crew?.builders[shot.frame.candidate]?.id !== builder)
          )
            continue
          if (
            (!shot.viewed && current(ticket, row, shot)) ||
            (shot.finding &&
              current(ticket, row, { ...shot, row: shot.finding }) &&
              ticket.worklog?.some((anchor) => current(ticket, anchor, shot)))
          )
            return shot.frame.image
        }
      },
    })
  }
  function list(ticket: Ticket) {
    const result: NonNullable<Ticket['screens']> = []
    for (const [run, shot] of shots) {
      if (ticket.id !== shot.id || !ticket.worklog?.some((row) => current(ticket, row, shot)))
        continue
      const { frame, row, comparison } = shot
      result.push({
        run,
        seq: shot.viewed?.seq ?? row.seq,
        viewed: shot.viewed,
        width: frame.width,
        height: frame.height,
        tester: row.name,
        candidate: frame.candidate,
        actions: 0,
        live: false,
        narrow: frame.width <= 390,
        ...(comparison ? { comparison: true as const } : {}),
      })
    }
    return result
  }
  function viewed(ticket: Ticket, agent: string) {
    const row = ticket.worklog?.findLast((r) => r.agent === agent)
    if (!row) return
    const previous = Array.from(shots.values()).at(-1)
    const at = Date.now()
    const group =
      previous?.viewed && current(ticket, row, previous) && at - previous.viewed.at < 60000
        ? previous.viewed
        : {
            seq: --sequence,
            at,
            agent,
            stage: row.stage,
            role: row.role,
            name: row.name,
            kind: 'action' as const,
            text: 'Viewed image',
          }
    feeds.get(ticket)?.capture(row, group)
  }
  return {
    bind,
    viewed,
    list,
    read: (run: string, ticket: Ticket) => {
      const shot = shots.get(run)
      if (shot && list(ticket).some((s) => s.run === run))
        return {
          ...shot.frame,
          step: 0,
          steps: [
            {
              index: 0,
              label: 'Shared screenshot',
              at: shot.viewed?.at ?? shot.row.at,
              desk: undefined,
            },
          ],
        }
    },
    clear() {
      shots.clear()
      bytes = 0
    },
  }
}
