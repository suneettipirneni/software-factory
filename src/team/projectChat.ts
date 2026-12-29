import { exchanges } from './exchanges.ts'
import type { Update } from './feed.ts'
import type { Attention } from './attention.ts'

// Keep the strip in sync with snoozes and resolved questions in Needs you.
// Only a unique, current journal row can replace the activity shortcut.
export function shiftMessages(sessions: Update[], posts: Update[], actions: Attention[]) {
  const waiting = new Set(actions.filter((a) => a.kind === 'Blocker').map((a) => a.post))
  const jobs = new Map<string, Update | null>()
  const messages = new Map<Update, Update>()
  const ids = new Set<string>()
  const collisions = new Set<string>()
  const seen = new Set<string>()
  for (const session of sessions) {
    const job = session.work?.job
    if (job) jobs.set(job, jobs.has(job) ? null : session)
  }
  if (!jobs.size) return { messages, rows: sessions, blocked: new Set<Update>() }
  for (const p of posts) {
    if (ids.has(p.id)) collisions.add(p.id)
    ids.add(p.id)
  }
  for (const p of posts) {
    if (p.reply?.type !== 'note' || p.reply.state !== 'current') continue
    const n = p.reply.update
    const session = jobs.get(n.job)
    if (!session?.work || session.repo !== p.repo || session.repo !== n.repo) continue
    if (seen.has(n.job)) {
      messages.delete(session)
      continue
    }
    seen.add(n.job)
    if (
      collisions.has(p.id) ||
      p.id !== 'team-update-' + n.id ||
      session.work.id !== n.source ||
      p.task !== n.source ||
      p.channel !== session.channel ||
      p.parent !== (session.parent ?? session.id) ||
      p.body !== n.body ||
      p.author !== n.author ||
      p.reply.answeredBy ||
      (n.kind === 'blocker' && !waiting.has(p))
    )
      continue
    messages.set(session, p)
  }
  const blocked = new Set<Update>()
  const active: Update[] = []
  for (const session of sessions) {
    const message = messages.get(session)
    if (message && waiting.has(message)) blocked.add(session)
    else active.push(session)
  }
  return { messages, rows: [...blocked, ...active], blocked }
}

// Mirror journal messages, never assignments or ordinary posts. Keep their
// original destination so opening one can only reply in the source thread.
export function projectChat(repo: string, posts: Update[], open?: Update) {
  const ids = new Set<string>()
  const ambiguous = new Set<string>()
  for (const post of posts) {
    if (post.repo !== repo) continue
    if (ids.has(post.id)) ambiguous.add(post.id)
    ids.add(post.id)
  }
  const roots = new Map<string, Update | null>()
  const notes = new Map<string, Update | null>()
  const live: Update[] = []
  for (const post of posts) {
    if (post.repo !== repo || ambiguous.has(post.id)) continue
    if (!post.parent) roots.set(post.id, roots.has(post.id) ? null : post)
    if (
      post.work?.following &&
      post.work.source === 'Codex' &&
      post.work.repo === repo &&
      !post.work.side &&
      post.work.job &&
      post.phase === 'Active'
    )
      live.push(post)
    if (post.reply?.type !== 'note') continue
    const n = post.reply.update
    if (
      n.repo !== repo ||
      n.source !== post.task ||
      n.author !== post.author ||
      n.body !== post.body ||
      n.created !== post.created ||
      post.id !== 'team-update-' + n.id
    )
      continue
    notes.set(n.id, notes.has(n.id) ? null : post)
  }
  // Delivery receipts are generated only while the saved source still matches.
  // Project journal rows by identity so they never become ordinary thread input.
  const deliveries =
    open && roots.get(open.id) === open
      ? posts
          .filter(
            (p) =>
              p.repo === repo && p.channel === open.channel && p.parent === open.id && p.delivery,
          )
          .map((p) => p.delivery!)
      : []
  const assignments = new Map<string, { goal: string; author: string; task: number } | null>()
  for (const delivery of deliveries) {
    for (const turn of delivery.handoffs) {
      if (!turn.task) continue
      assignments.set(
        turn.job,
        assignments.has(turn.job)
          ? null
          : { goal: delivery.goal, author: turn.author, task: turn.task.id },
      )
    }
  }
  const threadNotes = new Set<Update>()
  const quotes = new Map<Update, Update>()
  const answers = new Map<Update, Update[]>()
  const mirrors: Update[] = []
  for (const post of notes.values()) {
    if (post?.reply?.type !== 'note' || !post.parent) continue
    const root = roots.get(post.parent)
    if (!root || root.channel !== post.channel) continue
    const n = post.reply.update
    const prev = n.replyTo && notes.get(n.replyTo)
    if (
      prev &&
      prev !== post &&
      prev.channel === post.channel &&
      prev.parent === post.parent &&
      prev.created <= post.created &&
      prev.task !== post.task
    ) {
      quotes.set(post, prev)
      const rows = answers.get(prev) ?? []
      rows.push(post)
      answers.set(prev, rows)
    }
    if (
      post.channel === 'goals' &&
      (root.work?.goal || root.builder) &&
      post.reply.state !== 'history'
    ) {
      mirrors.push(post)
      const assignment = assignments.get(n.job)
      if (
        assignment &&
        assignment.goal === (root.work?.goal ?? root.builder?.goal) &&
        assignment.task === n.source &&
        assignment.author === n.author
      )
        threadNotes.add(post)
    }
  }
  for (const post of posts) {
    if (
      post.repo !== repo ||
      ambiguous.has(post.id) ||
      post.reply?.type !== 'steering' ||
      !post.reply.blockerId ||
      !post.parent
    )
      continue
    const question = notes.get(post.reply.blockerId)
    if (
      question?.reply?.type !== 'note' ||
      question.reply.answeredBy !== post.id ||
      question.task !== post.task ||
      question.channel !== post.channel ||
      question.parent !== post.parent ||
      roots.get(post.parent)?.channel !== post.channel
    )
      continue
    quotes.set(post, question)
    const rows = answers.get(question) ?? []
    rows.push(post)
    answers.set(question, rows)
  }
  const sessions = live.filter((p) => roots.get(p.parent ?? p.id)?.channel === p.channel)
  const activeTasks = new Set(deliveries.filter((d) => d.phase === 'working').map((d) => d.task))
  return {
    threadLive: sessions.filter(
      (p) =>
        p.work &&
        activeTasks.has(p.work) &&
        p.work.job &&
        assignments.get(p.work.job)?.task === p.work.id,
    ),
    quotes,
    exchanges: exchanges(quotes),
    answers,
    threadNotes,
    deliveries,
    mirrors: mirrors.slice(-60),
    live: sessions,
  }
}
