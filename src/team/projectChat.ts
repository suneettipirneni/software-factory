import type { Update } from './feed.ts'

// Mirror journal messages, never assignments or ordinary posts. Keep their
// original destination so opening one can only reply in the source thread.
export function projectChat(repo: string, posts: Update[], open?: Update) {
  const roots = new Map<string, Update | null>()
  const notes = new Map<string, Update | null>()
  const live: Update[] = []
  for (const post of posts) {
    if (post.repo !== repo) continue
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
    answers,
    threadNotes,
    deliveries,
    mirrors: mirrors.slice(-60),
    live: sessions,
  }
}
