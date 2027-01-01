import type { Update } from './feed.ts'

// The journal owns assignments and Team owns messages. Collapse only the
// presentation of an exact, completed pair. Leave both identities intact
// for steering, quoted replies, search, unread tracking and saved links.
export function goalMessages(repo: string, rows: Update[]) {
  const sessions = new Map<Update, Update>()
  const receipts = new Set<Update>()
  const ids = new Map<string, Update | null>()
  const tasks = new Map<number, Update | null>()
  const jobs = new Set<string>()
  const ambiguous = new Set<string>()
  const notesByJob = new Set<string>()
  const notes: Update[] = []
  for (const row of rows) {
    if (row.repo !== repo) continue
    ids.set(row.id, ids.has(row.id) ? null : row)
    if (row.work) {
      const { id, job } = row.work
      tasks.set(id, tasks.has(id) ? null : row)
      if (job) {
        if (jobs.has(job)) ambiguous.add(job)
        jobs.add(job)
      }
    }
    if (
      row.channel === 'goals' &&
      row.parent &&
      row.reply?.type === 'note' &&
      row.reply.state === 'current'
    ) {
      const job = row.reply.update.job
      if (notesByJob.has(job)) ambiguous.add(job)
      notesByJob.add(job)
      notes.push(row)
    }
  }
  for (const note of notes) {
    if (!note.parent || note.reply?.type !== 'note') continue
    const { update } = note.reply
    const root = ids.get(note.parent)
    const session = tasks.get(update.source)
    const task = session?.work
    if (
      !root ||
      root.parent ||
      root.channel !== 'goals' ||
      !session ||
      !task?.goal ||
      task.repo !== repo ||
      task.goal !== (root.work?.goal ?? root.builder?.goal) ||
      task.following ||
      task.outcome !== 'completed' ||
      task.source !== 'Codex' ||
      task.side ||
      session.channel !== note.channel ||
      session.parent !== note.parent ||
      session.pinned ||
      session.id !== update.job ||
      task.job !== update.job ||
      ambiguous.has(update.job) ||
      session.task !== task.id ||
      note.task !== task.id ||
      ids.get(session.id) !== session ||
      update.kind !== 'handoff' ||
      update.repo !== repo ||
      note.author !== session.author ||
      update.author !== note.author ||
      note.body !== update.body ||
      note.id !== 'team-update-' + update.id ||
      ids.get(note.id) !== note
    )
      continue
    sessions.set(note, session)
    receipts.add(session)
  }
  return { sessions, receipts }
}

// Both the channel and thread overview count the same visible replies.
// Index once per feed render instead of scanning every post per message.
export function channelReplies(
  rows: Update[],
  receipts: ReadonlySet<Update>,
  echoes: ReadonlySet<Update>,
) {
  const replies = new Map<string, Update[]>()
  for (const row of rows) {
    if (
      !row.parent ||
      row.assignment ||
      (row.reply?.type === 'note' && row.reply.state === 'conversation') ||
      receipts.has(row) ||
      echoes.has(row) ||
      (row.author === 'Factory' && !row.reply && !row.builder && !row.delivery)
    )
      continue
    const list = replies.get(row.parent) ?? []
    list.push(row)
    replies.set(row.parent, list)
  }
  return replies
}
