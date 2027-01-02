import { permitsVerification } from './verificationPass.ts'
import { sessionPauses } from './sessionPause.ts'
import { codexProfile } from './home.ts'
import { directory } from './people.ts'
import { basename } from 'node:path'
import { experience } from '../production/experience.ts'
import { humanChat } from './humanChat.ts'
import { skillCalls } from './skillTool.ts'
import { boardCalls } from './boardTool.ts'
import { verificationHistory } from './initiative.ts'
import { noticeReporter } from './friction.ts'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { ServerResponse } from 'node:http'
import { journalFailure, launch, type Job, type Request } from '../harness.ts'
import { launchReviewed } from './sessionReview.ts'
import { checkpoint } from './verificationHistory.ts'
import { z } from 'zod'
import type { openStore } from '../storage.ts'

type Journal = ReturnType<typeof openStore>
type JournalStatus = { phase: 'clear' | 'pending'; pending: number }
const retryReceipt = z.object({
  prompt: z.string().min(1),
  cycle: z.number().int().positive(),
  history: checkpoint.optional(),
  findings: z.array(z.string()).optional(),
  snapshots: z.array(z.string()).optional(),
  probes: z.array(z.string().regex(/^[0-9a-f]{64}$/)).optional(),
})
export function supervisor(
  cwd: string,
  binary: string,
  db: Journal,
  preview?: import('../browser.ts').PreviewService,
  verifyCheckout?: () => void,
  board?: Pick<ReturnType<typeof import('../board.ts').boardService>, 'agentFor' | 'agentAction'>,
) {
  const active = new Map<string, Job>()
  const conversations = new WeakMap<Job, string>()
  const writing = () => [...active.values()].some((job) => job.access === 'workspace-write')
  // Failed writes release the worker immediately. Retain at most the admitted
  // turns until their terminal errors can be committed, never rerun the work.
  const pending = new Map<string, Job>()
  let closed = false
  db.recover()
  const pauses = sessionPauses(
    db,
    active,
    () => {
      if (closed) throw Error('Workspace closed.')
      verifyCheckout?.()
      return codexProfile(cwd).id
    },
    start,
  )
  function repair(job: Job) {
    if (job.journal !== 'failure-pending') return
    const seq = job.events.length - 1
    try {
      append(job, job.events[seq], seq)
    } catch {
      // A lost commit response followed by a read outage can leave the slot
      // occupied. Never overwrite a committed event or retry its tool action.
      try {
        const row = db.find(job.id)
        const saved = db.events(job.id)
        if (!row || saved.length !== seq + 1) return
        if (row.outcome === 'running') {
          const failure = journalFailure(saved.length)
          // Advance the retained cursor before trying the new slot. If this
          // commit also loses its acknowledgement, retry the exact same event.
          job.events = [...saved, failure]
          append(job, failure, saved.length)
        } else {
          // A terminal transaction was durable before the connection failed.
          // Let subsequent lookups use the authoritative journal.
          job.outcome = row.outcome
          job.events = saved
          job.journal = 'commit-verified'
          pending.delete(job.id)
          return
        }
      } catch {
        return
      }
    }
    job.journal = 'failure-recorded'
    pending.delete(job.id)
  }
  function journalStatus(): JournalStatus {
    return { phase: pending.size ? 'pending' : 'clear', pending: pending.size }
  }
  function retryJournal(): JournalStatus {
    if (closed) throw Error('Workspace closed.')
    verifyCheckout?.()
    for (const failed of pending.values()) repair(failed)
    return journalStatus()
  }
  function retain(job: Job) {
    const snapshot: Job = {
      ...job,
      stop() {},
      steer: undefined,
      updates: new EventEmitter(),
    }
    pending.set(job.id, snapshot)
    repair(snapshot)
    job.journal = snapshot.journal
  }
  function append(job: Job, line: string, seq = job.events.length) {
    try {
      db.append(job.id, seq, line, job.thread, job.outcome)
    } catch (error) {
      // Only an exact readback can resolve an ambiguous commit.
      if (db.find(job.id)?.outcome !== job.outcome || db.events(job.id)[seq] !== line) throw error
    }
  }
  function find(id?: string): Job | undefined {
    if (!id) return
    const live = active.get(id)
    if (live) return live
    const failed = pending.get(id)
    if (failed) {
      repair(failed)
      return failed
    }
    const row = db.find(id)
    if (!row) return
    // A committed admission without a live child still owns its request ID.
    if (row.outcome === 'running') {
      const events = db.events(id)
      events.push(journalFailure(events.length))
      const orphan: Job = {
        id,
        access: row.access,
        thread: row.thread || undefined,
        events,
        done: true,
        outcome: 'failed',
        journal: 'failure-pending',
        updates: new EventEmitter(),
        stop() {},
      }
      retain(orphan)
      return orphan
    }
    let lines: string[] | undefined
    return {
      id,
      access: row.access,
      thread: row.thread || undefined,
      outcome: row.outcome,
      manualHold: row.owner?.manualHold,
      done: true,
      updates: new EventEmitter(),
      stop() {
        if (row.outcome === 'paused') db.stopPaused(id)
      },
      get events() {
        if (!lines) {
          lines = db.events(id)
          if (row.outcome === 'interrupted')
            lines.push(
              JSON.stringify({
                seq: lines.length,
                type: 'error',
                message: 'Local runner restarted before this turn finished.',
              }),
            )
        }
        return lines
      },
    }
  }
  function start(
    input: Request,
    id: string = randomUUID(),
    admission?: import('../db/admissions.ts').Admission,
  ) {
    if (input.side && (input.access !== 'read-only' || input.browser))
      throw Error('Side chats are read-only.')
    if (closed) throw Error('Workspace closed.')
    // A transport retry must attach to the original job, never start another write.
    const existing = find(id)
    if (existing) return existing
    for (const failed of pending.values()) repair(failed)
    if (pending.size)
      throw Error('Local event storage failed. Check disk space before starting another turn.')
    // Team turns use a fresh ephemeral thread and the local discussion journal.
    // Never extend this exemption to a resume, browser grant or queued delivery.
    const session = admission?.session
    const handoff = session?.handoff
    const conversation =
      input.access === 'read-only' &&
      !input.thread &&
      !input.browser &&
      !input.side &&
      admission?.access === 'read-only' &&
      !admission.id &&
      !admission.browser &&
      admission.queueId === undefined &&
      !session?.automation &&
      !session?.delegation &&
      !session?.investigation &&
      input.origin &&
      admission.origin?.repo === input.origin.repo &&
      admission.origin.source === input.origin.source &&
      handoff?.attempt &&
      handoff.channel &&
      handoff.discussion
    if (
      active.size >= 4 ||
      [...active.values()].some(
        (job) =>
          (input.access === 'workspace-write' && !conversations.has(job)) ||
          (job.access === 'workspace-write' && !input.side && !conversation) ||
          (conversation && conversations.get(job) === conversation) ||
          (input.thread && job.thread === input.thread),
      )
    )
      throw Error('Workspace is busy. Wait for the current run to finish.')
    verifyCheckout?.()
    // A resumed turn can omit launch context. Recover its workflow from the
    // admitted session before deciding whether it already has a reviewer.
    const previous = admission?.id && admission.origin ? db.sessionForJob(admission.id) : undefined
    const interactive =
      !!admission &&
      !input.side &&
      input.teamParents === undefined &&
      !admission.session?.handoff &&
      !admission.session?.automation &&
      !previous?.automation &&
      !previous?.handoff &&
      !previous?.goal &&
      admission.queueId === undefined
    const reviewed = interactive && input.access === 'workspace-write'
    let retry: Parameters<typeof launchReviewed>[4]
    let operatorRequest = admission?.prompt
    if (admission?.resumePaused && admission.id) {
      const terminal = JSON.parse(db.events(admission.id).at(-1) ?? '{}')
      if (terminal.pause?.restricted && operatorRequest && permitsVerification(operatorRequest))
        operatorRequest += '\nDo not run tests or verification.'
    }
    if (admission?.retryReview || (admission?.resumePaused && reviewed)) {
      if (
        !reviewed ||
        !input.thread ||
        !admission.id ||
        !previous ||
        input.browser ||
        db.find(admission.id)?.thread !== input.thread ||
        previous.id !== admission.origin?.source ||
        previous.repo !== admission.origin?.repo
      )
        throw Error('Reopen the original session to retry its review.')
      const last = db.events(admission.id).at(-1)
      const event = last && JSON.parse(last)
      const receipt = retryReceipt.safeParse(event?.type === 'error' && event.reviewRetry)
      if (!receipt.success || (event.pause && !admission.resumePaused))
        throw Error('This turn has no independent review to retry.')
      const context = receipt.data
      retry = {
        reviewOnly: !!admission.retryReview,
        reviewPrompt: admission.resumePaused ? context.prompt : undefined,
        cycle: context.cycle,
        history: context.history,
        probes: context.probes,
        findings: context.findings,
        snapshots: context.snapshots,
      }
      if (retry.reviewOnly) input = { ...input, prompt: context.prompt }
    }
    const history =
      admission?.origin &&
      admission.id &&
      input.thread &&
      !input.side &&
      !admission.session?.handoff
        ? verificationHistory(input.access, input.thread, db.events(admission.id), cwd)
        : undefined
    const member =
      !input.side &&
      input.origin &&
      board?.agentFor(admission?.session?.profileId, input.origin.reporter)
    const author = input.origin?.reporter
    const repo = input.origin?.repo
    const human =
      member &&
      board &&
      author &&
      repo &&
      admission?.origin &&
      !input.thread &&
      !session?.automation &&
      !session?.delegation &&
      !session?.investigation &&
      admission.queueId === undefined &&
      board.agentFor(undefined, author) === member
        ? humanChat(
            repo,
            member,
            {
              posts: db.goalPosts,
              reactions: (channel) => db.recentReactions(repo, channel),
              current: () =>
                !closed &&
                !job.done &&
                active.get(id) === job &&
                board.agentFor(undefined, author) === member,
              spent: (post) => db.reacted(repo, member, post),
            },
            handoff,
          )
        : undefined
    const skills =
      member && board
        ? skillCalls(cwd, member, () => {
            if (
              closed ||
              job.done ||
              active.get(id) !== job ||
              board.agentFor(member, undefined) !== member
            )
              throw Error('Inactive teammate.')
            verifyCheckout?.()
          })
        : undefined
    const tickets =
      member && board
        ? boardCalls((args) => {
            if (closed || job.done || active.get(id) !== job) throw Error('Inactive turn.')
            verifyCheckout?.()
            return board.agentAction(member, args)
          })
        : undefined
    const browser = input.browser ? preview?.claim(input.browser, id) : undefined
    if (input.browser && !browser) throw Error('Preview unavailable.')
    let job: Job
    try {
      db.start(id, input.access, admission)
    } catch (error) {
      browser?.release()
      throw error
    }
    try {
      const options: NonNullable<Parameters<typeof launch>[3]> = {
        id,
        browser,
        human,
        tickets,
        channels:
          member && board && repo === 'local/' + basename(cwd)
            ? (args: unknown) => {
                if (
                  closed ||
                  job.done ||
                  active.get(id) !== job ||
                  board.agentFor(member, undefined) !== member
                )
                  return { unavailable: true }
                verifyCheckout?.()
                return db.readChannels(repo, args)
              }
            : undefined,
        people:
          member && board && repo === 'local/' + basename(cwd)
            ? (args: unknown) => {
                if (
                  closed ||
                  job.done ||
                  active.get(id) !== job ||
                  board.agentFor(member, undefined) !== member
                )
                  return { unavailable: true }
                verifyCheckout?.()
                return directory(
                  args,
                  db.profiles().filter((p) => !p.repo || p.repo === repo),
                  db.readProduction(repo),
                  () => experience(cwd),
                )
              }
            : undefined,
        skills,
        history,
        // Goals and Team discussions construct their next prompt from the local
        // journal. Only interactive sessions need a durable Codex resume handle.
        ephemeral:
          !input.thread && (input.teamParents !== undefined || !!admission?.session?.handoff),
        workSession: !!admission && !input.side && !admission.session?.handoff,
        interactive,
        operatorRequest,
        report:
          input.origin && !input.side ? noticeReporter(input.origin, id, db.fileNotice) : undefined,
        artifact:
          input.origin && !input.side
            ? (call, args) =>
                db.attachArtifact(id, call, args, () => {
                  if (closed || !job || job.done || active.get(id) !== job)
                    throw Error('Inactive turn.')
                  verifyCheckout?.()
                })
            : undefined,
        record: append,
      }
      const first = previous?.entries[0]
      const conversationRequest = !retry && first?.kind === 'user' ? first.text : undefined
      job = reviewed
        ? launchReviewed(
            cwd,
            input,
            binary,
            {
              ...options,
              conversationRequest,
              operatorRequest: retry?.reviewOnly ? undefined : operatorRequest,
            },
            retry,
            verifyCheckout,
          )
        : launch(cwd, input, binary, options)
    } catch {
      browser?.release()
      // Admission is durable, even when process creation fails synchronously.
      // Expose the terminal event through the same replay path as async errors.
      const line = JSON.stringify({
        seq: 0,
        type: 'error',
        message: 'Could not launch the local Codex process.',
      })
      const failed: Job = {
        id,
        access: input.access,
        thread: input.thread,
        done: true,
        events: [],
        outcome: 'failed',
        updates: new EventEmitter(),
        stop() {},
      }
      try {
        append(failed, line)
        failed.events.push(line)
      } catch {
        failed.events.push(journalFailure(0))
        failed.journal = 'failure-pending'
        retain(failed)
      }
      return failed
    }
    if (conversation) conversations.set(job, conversation)
    if (
      interactive &&
      admission?.origin &&
      !session?.delegation &&
      !session?.investigation &&
      !previous?.delegation &&
      !previous?.investigation
    )
      pauses.eligible.set(job, { ...admission, prompt: operatorRequest ?? admission.prompt })
    active.set(id, job)
    job.updates.on('update', () => {
      if (job.done) {
        active.delete(id)
        if (job.journal === 'failure-pending') retain(job)
        browser?.release()
      }
    })
    return job
  }
  function close() {
    closed = true
    for (const job of active.values()) job.stop()
    for (const failed of pending.values()) repair(failed)
  }
  return {
    start,
    find,
    pause: pauses.pause,
    resume: pauses.resume,
    pauseForShutdown: pauses.pauseForShutdown,
    resumeAfterShutdown: pauses.resumeAfterShutdown,
    close,
    writing,
    journalStatus,
    retryJournal,
    activeCount: () => active.size,
  }
}
export type Supervisor = ReturnType<typeof supervisor>
export function streamEvents(job: Job, offset: number, res: ServerResponse) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > job.events.length)
    throw Error('Invalid event cursor.')
  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson',
    'Cache-Control': 'no-store, no-transform',
  })
  res.flushHeaders()
  function detach() {
    job.updates.off('update', push)
    res.off('drain', subscribe)
  }
  function push() {
    if (res.destroyed || res.writableEnded) return detach()
    while (offset < job.events.length) {
      if (!res.write(job.events[offset++] + '\n')) {
        detach()
        res.once('drain', subscribe)
        return
      }
    }
    if (job.done) {
      detach()
      const pauseReason =
        job.outcome === 'paused'
          ? job.manualHold
            ? 'manual'
            : JSON.parse(job.events.at(-1) ?? '{}').pause?.reason
          : undefined
      res.end(
        JSON.stringify({
          type: 'end',
          resumable: !!job.thread,
          outcome: job.outcome,
          pauseReason,
        }) + '\n',
      )
    }
  }
  function subscribe() {
    job.updates.on('update', push)
    push()
  }
  res.once('close', detach)
  subscribe()
}
