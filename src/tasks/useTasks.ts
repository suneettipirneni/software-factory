import { threadRevision, type ThreadNote } from '../team/threadRevision'
import { demoRevision, type DemoNote } from '../transcript/demoFeedback'
import { reviewState } from './automaticReview'
import type { automaticEvidence } from '../../shared/automaticReview'
import { changeOccurrence, type ScheduleAction } from '../workspace/runHistory'
import { sessionCode } from '../../shared/sessionCode.ts'
import {
  replacedTurns,
  handoffJobs,
  taskClock,
  tickTasks,
  patchTask,
  needsTaskSave,
} from './taskCollection'
import { identity } from './identity'
import { importScheduled } from './scheduled'
import type { RecordItem, ScheduledTicket } from '../../shared/contracts'
import { queueRetry } from './retryDelivery'
import { assertReady } from '../../shared/deliveries'
import {
  acceptsCommand,
  resumedTasks,
  reconcileSessions,
  type ResumeReceipt,
  type SessionCommand,
} from './sessionControl'
import { flushWrites, unsavedChanges, request } from '../workspace/storage'
import { flushSync } from 'react-dom'
import { useGoals } from '../goals/useGoals'
import { progress, reports } from './simulation'
import { stored, persist, connected } from '../workspace/storage'
import { useEffect, useMemo, useRef, useState } from 'react'
import { initialTasks, reply } from './data'
import { follow, run, type Launch } from './codex'
import type { Entry, Task } from './types'
import { readTranscript } from '../transcript/read'
import { UnconfirmedLaunch } from './eventReader'

// A new session has no queued row to hold its dispatch identity. Keep the
// original input and source together until the operator resolves the receipt.
export class PendingSession extends Error {
  readonly requestId: string
  readonly retry: () => Promise<Task>
  constructor(error: UnconfirmedLaunch, retry: () => Promise<Task>) {
    super(error.message)
    this.requestId = error.requestId
    this.retry = retry
  }
}

const key = 'factory.local.v1'
function saveTasks(tasks: Task[], feedback?: 'inline') {
  persist(
    'tasks',
    tasks.filter(
      (t): t is Task & { source: Exclude<Task['source'], 'Transcript'> } =>
        t.source !== 'Transcript',
    ),
    feedback,
  )
}
function load(): Task[] {
  if (connected) return stored<Task[]>('tasks', [])

  try {
    const tasks = JSON.parse(localStorage.getItem(key) || 'null')
    const live = JSON.parse(sessionStorage.getItem('factory.runs') || '[]') as Task[]
    if (Array.isArray(tasks) && tasks.length)
      return [
        ...live,
        ...tasks.map((t) => (t.source === 'Transcript' ? t : { ...t, agent: 'Codex' as const })),
      ]
  } catch {
    /* Unavailable storage should not prevent the floor from opening. */
  }
  return []
}
export function useTasks() {
  const [tasks, setTasks] = useState(load)
  const control = useGoals(setTasks)
  const [warning, setWarning] = useState('')
  const handles = useRef(
    new Map<number, { handle: FileSystemFileHandle; modified: number; size: number }>(),
  )
  const nextId = useRef(0)
  if (!nextId.current)
    nextId.current = tasks.reduce((max, t) => (t.goal ? max : Math.max(max, t.id)), 146) + 1
  function update(id: number, patch: Partial<Task>) {
    setTasks((prev) => patchTask(prev, id, patch))
  }
  const clock = useMemo(() => taskClock(tasks, Date.now()), [tasks])
  const wake = clock.phase === 'sleeping' ? clock.until : undefined
  useEffect(() => {
    if (clock.phase === 'ticking') {
      const timer = setInterval(() => setTasks((prev) => tickTasks(prev, progress)), 1000)
      return () => clearInterval(timer)
    }
    if (wake !== undefined) {
      // A snooze expires even when no worker is active. Re-evaluate date filters once.
      let timer: ReturnType<typeof setTimeout>
      function scheduleWake(until: number) {
        const delay = until - Date.now()
        if (delay <= 0) setTasks((rows) => rows.slice())
        else timer = setTimeout(() => scheduleWake(until), Math.min(delay, 2147483647))
      }
      scheduleWake(wake)
      return () => clearTimeout(timer)
    }
  }, [clock.phase, wake])
  // Only the delivery needs sign-off. Preserve intermediate transcripts in History
  // and remember filing so a manual reopen or follow-up stays in the inbox.
  const replaced = useMemo(() => replacedTurns(control.goals), [control.goals])
  const priorTurns = useMemo(() => handoffJobs(control.goals), [control.goals])
  useEffect(() => {
    const ready = new Set(
      tasks.filter(
        (t) =>
          t.handoff &&
          !t.handoffFiled &&
          t.base === 1 &&
          t.stage === 'Review' &&
          !t.following &&
          (t.outcome === 'completed' || replaced(t)) &&
          !t.decision &&
          (!t.goal || (t.job && priorTurns.get(t.job) === t.goal)),
      ),
    )
    if (!ready.size) return
    setTasks((prev) =>
      prev.map((t) => (ready.has(t) ? { ...t, stage: 'Done', handoffFiled: true } : t)),
    )
  }, [tasks, priorTurns, replaced])
  const persisted = useRef(tasks)
  persisted.current = tasks
  function deliver(rows: ScheduledTicket[]) {
    setTasks((prev) => importScheduled(prev, rows))
  }
  // Running turns are replayable from their job journal. Avoid rewriting the
  // workspace for every token or clock tick, especially with multiple readers.
  const previous = useRef(tasks)
  const approval = useRef<'idle' | 'draining' | 'saving'>('idle')
  useEffect(() => {
    if (!connected || approval.current === 'saving') return
    if (needsTaskSave(previous.current, tasks)) saveTasks(tasks)
    previous.current = tasks
  }, [tasks])

  async function sendReviewNote(note: DemoNote | ThreadNote) {
    const goal = control.goals.find((g) => g.id === note.goal.id && g.repo === note.goal.repo)
    const plan =
      goal &&
      ('file' in note
        ? demoRevision({ ...note, goal }, persisted.current)
        : threadRevision({ ...note, goal }, persisted.current))
    if (
      !connected ||
      !plan ||
      goal?.write !== note.goal.write ||
      goal.cycle !== note.goal.cycle ||
      goal.budget !== note.goal.budget
    )
      throw Error('This review changed. Open the latest delivery.')
    if (
      approval.current !== 'idle' ||
      control.busy ||
      control.goals.some((g) => g.status === 'running')
    )
      throw Error('Wait for the current action to finish.')
    // Persist the note first. The service compares its exact contents and
    // Reviewer job before it can reserve the next Builder.
    flushSync(() => update(note.task.id, plan.patch))
    return control.load(plan.request)
  }

  // Keep the decision out of the UI and dependency graph until the local
  // runner accepts it. Background task updates are folded in after the write.
  async function approve(
    task: Task,
    repairProof?: Task['repairProof'],
    receipt?: ReturnType<typeof automaticEvidence> | import('./types').ReviewSignoff,
  ) {
    if (approval.current !== 'idle') throw Error('Another approval is saving.')
    const changed = 'This delivery changed. Review the latest version before approving.'
    const patch = {
      stage: 'Done',
      decision: 'Approved',
      ...receipt,
      repairProof,
      paused: false,
      following: false,
    } as const
    if (!connected || task.source === 'Transcript') {
      update(task.id, patch)
      return
    }
    approval.current = 'draining'
    try {
      await flushWrites()
      if (!persisted.current.includes(task) || task.stage !== 'Review' || task.following)
        throw Error(changed)
      const submitted = patchTask(persisted.current, task.id, patch)
      approval.current = 'saving'
      saveTasks(submitted, 'inline')
      try {
        await flushWrites()
      } catch (error) {
        if (unsavedChanges().tasks) throw error
      }
      if (!persisted.current.includes(task)) throw Error(changed)
      previous.current = submitted
      approval.current = 'idle'
      flushSync(() =>
        setTasks((rows) => (rows.includes(task) ? patchTask(rows, task.id, patch) : rows)),
      )
      if (!persisted.current.some((row) => row.id === task.id && row.decision === 'Approved'))
        throw Error(changed)
    } finally {
      // Supersede a rejected decision so a later retry can't approve it.
      if (approval.current === 'saving') saveTasks(persisted.current)
      approval.current = 'idle'
    }
  }
  // Process one checkpoint at a time through the same journal gate as
  // manual decisions. A rejected save needs explicit operator attention.
  const attempts = useRef(new Map<string, 'saving' | 'failed' | 'recorded'>())
  useEffect(() => {
    if (!connected || approval.current !== 'idle') return
    for (const goal of control.goals) {
      const state = reviewState(goal, tasks)
      if (state.phase !== 'ready') continue
      const job = state.task.job!
      if (attempts.current.has(job)) continue
      attempts.current.set(job, 'saving')
      void approve(state.task, undefined, state.receipt).then(
        () => attempts.current.set(job, 'recorded'),
        () => {
          attempts.current.set(job, 'failed')
          setWarning(
            'Automatic approval could not be confirmed for ' +
              goal.title +
              '. Check the delivery record before proceeding.',
          )
        },
      )
      break
    }
  }, [tasks, control.goals])
  useEffect(() => {
    if (connected) return
    let saved = persisted.current
    function save() {
      if (saved === persisted.current) return
      try {
        localStorage.setItem(
          key,
          JSON.stringify(
            persisted.current.filter((t) => t.source !== 'Transcript' && t.source !== 'Codex'),
          ),
        )
        sessionStorage.setItem(
          'factory.runs',
          JSON.stringify(persisted.current.filter((t) => t.source === 'Codex')),
        )
        saved = persisted.current
      } catch {
        setWarning('Could not save tasks. Browser storage is unavailable or full.')
      }
    }
    window.addEventListener('pagehide', save)
    const interval = setInterval(save, 5000)
    return () => {
      clearInterval(interval)
      window.removeEventListener('pagehide', save)
    }
  }, [])
  const activeFiles = useRef(new Set<number>())
  useEffect(() => {
    const active = activeFiles.current
    active.clear()
    if (!handles.current.size) return
    for (const task of tasks)
      if (task.source === 'Transcript' && task.following && !task.paused) active.add(task.id)
  }, [tasks])
  const followingFiles =
    handles.current.size > 0 &&
    tasks.some((t) => t.source === 'Transcript' && t.following && !t.paused)
  useEffect(() => {
    if (!followingFiles) return
    let stopped = false
    let timer: number
    async function poll() {
      for (const [id, source] of handles.current) {
        if (stopped) return
        const current = () =>
          !stopped && handles.current.get(id) === source && activeFiles.current.has(id)
        if (!current()) continue
        try {
          const file = await source.handle.getFile()
          if (source.modified === file.lastModified && source.size === file.size) continue
          const result = await readTranscript(file)
          if (!current()) continue
          if (result.entries.length || !file.size)
            update(id, { entries: result.entries, agent: result.agent, stage: result.stage })
          source.modified = file.lastModified
          source.size = file.size
        } catch (e) {
          if (!current()) continue
          if (e instanceof DOMException && e.name === 'NotReadableError') continue
          handles.current.delete(id)
          update(id, { following: false })
          setWarning(
            'Stopped following ' +
              sessionCode(id) +
              '. ' +
              (e instanceof Error ? e.message : 'File access lost.'),
          )
        }
      }
      if (!stopped) timer = window.setTimeout(poll, 1250)
    }
    poll()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [followingFiles])
  const watchers = useRef(new Map<string, () => void>())
  useEffect(() => {
    const following = new Set(tasks.filter((t) => t.following && t.job).map((t) => t.job))
    for (const [job, dispose] of watchers.current) {
      if (following.has(job)) continue
      dispose()
      watchers.current.delete(job)
    }
    for (const t of tasks) {
      if (!t.following || !t.job || watchers.current.has(t.job)) continue
      watchers.current.set(
        t.job,
        follow(t, (id, patch, completion) => {
          setTasks((rows) => patchTask(rows, id, patch, t.job, completion))
        }),
      )
    }
  }, [tasks])
  useEffect(
    () => () => {
      watchers.current.forEach((dispose) => dispose())
      watchers.current.clear()
    },
    [],
  )
  const launching = useRef(new Set<number>())
  useEffect(() => {
    if (!connected) return
    let pending: AbortController | undefined
    function reactivate() {
      pending?.abort()
      const abort = new AbortController()
      pending = abort
      // Read admission receipts only. Importing the full saved workspace here
      // could drop unsaved edits or authorize a stale replacement.
      void request<{ tasks?: Task[] }>('state', {}, abort.signal)
        .then(({ tasks }) => {
          if (abort.signal.aborted || !tasks) return
          setTasks((rows) => reconcileSessions(rows, tasks))
        })
        .catch(() => {
          if (!abort.signal.aborted)
            setWarning('Could not refresh resumed sessions. Reload to reconnect.')
        })
    }
    window.addEventListener('factory:resumed', reactivate)
    return () => {
      pending?.abort()
      window.removeEventListener('factory:resumed', reactivate)
    }
  }, [])
  const resumeRequests = useRef(new Map<string, string>())
  async function controlSession(task: Task, action: SessionCommand) {
    const id = task.job
    const isCurrent = (row: Task) =>
      row.id === task.id && row.job === id && row.repo === task.repo && acceptsCommand(row, action)
    if (!id || launching.current.has(task.id) || !persisted.current.some(isCurrent))
      throw Error('This session has already moved on.')
    launching.current.add(task.id)
    try {
      if (action !== 'resume') {
        await request(action, { id })
        if (action === 'stop' && task.outcome === 'paused')
          setTasks((rows) =>
            rows.some((row) => isCurrent(row) && row.outcome === 'paused')
              ? patchTask(rows, task.id, {
                  outcome: 'stopped',
                  stage: 'Review',
                  pauseReason: undefined,
                  paused: false,
                  resumable: false,
                })
              : rows,
          )
        return
      }
      // A lost acknowledgement can be retried against the same durable admission.
      const requestId = resumeRequests.current.get(id) ?? crypto.randomUUID()
      resumeRequests.current.set(id, requestId)
      const receipt = await request<ResumeReceipt>('resume', { id, requestId })
      if (
        receipt.id !== requestId ||
        resumedTasks(persisted.current, task, receipt) === persisted.current
      )
        throw Error('Could not confirm the resumed session. Reload to check its status.')
      resumeRequests.current.delete(id)
      setTasks((rows) => resumedTasks(rows, task, receipt))
    } finally {
      launching.current.delete(task.id)
    }
  }
  async function create(input: Launch, live: boolean) {
    const id = input.queueId
    if (input.investigation && !live) throw Error('CI investigations require a Codex session.')
    if (id === undefined) return dispatch(input, live)
    if (launching.current.has(id)) throw Error('This session is already starting.')
    launching.current.add(id)
    try {
      await flushWrites()
      assertReady(persisted.current, id)
      const row = persisted.current.find((t) => t.id === id)!
      if (row.repo !== input.repo) throw Error('The selected project has changed.')
      if (row.investigation && !input.investigation)
        throw Error('Reopen the saved CI investigation.')
      if (row.automation && !live) throw Error('Scheduled work requires a Codex session.')
      if (row.report && !live) throw Error('Report deliveries require a Codex session.')
      return await dispatch(input, live, row)
    } finally {
      launching.current.delete(id)
    }
  }
  async function dispatch(
    input: Launch,
    live: boolean,
    queued?: Task,
    source = queued?.id ?? nextId.current++,
    dispatchId = queued?.dispatchId,
    // The runner may publish findings before admission returns to the client.
    createdAt = queued?.createdAt ?? Date.now(),
  ): Promise<Task> {
    const { repo, profile, title, prompt, playbook } = input
    const turn = live
      ? await run({
          ...input,
          origin: { source, repo, reporter: profile },
          dispatchId,
        }).catch((error) => {
          if (!queued && error instanceof UnconfirmedLaunch) {
            throw new PendingSession(error, () =>
              dispatch(input, true, undefined, source, error.requestId, createdAt),
            )
          }
          throw error
        })
      : undefined
    const task: Task = {
      id: source,
      report: queued?.report,
      dispatchId: queued?.dispatchId,
      automation: queued?.automation ?? input.automation,
      parent: queued?.parent ?? input.parent,
      folder: queued?.folder,
      replaces: queued?.replaces,
      requires: queued?.requires,
      pinned: queued?.pinned,
      createdAt,
      repo,
      title,
      profile,
      playbook,
      profileId: input.profileId,
      profileRole: input.profileRole,
      references: input.references,
      referenceReceipts: input.referenceReceipts,
      instructions: input.instructions,
      delegation: input.delegation,
      investigation: input.investigation,
      handoff: input.handoff,
      agent: 'Codex',
      stage: 'Planning',
      seconds: 0,
      branch: repo,
      source: live ? 'Codex' : 'Local',
      entries: [{ kind: 'user', text: prompt }, reply(reports.Planning!)],
      ...turn,
      // A new Codex thread has no prior checks. Carry only the queued criteria.
      acceptance: queued?.acceptance?.map((check) => ({ ...check, done: false })),
    }
    setTasks((prev) => [task, ...prev.filter((t) => t.id !== task.id)])
    return task
  }
  async function open(file: File, repo: string, handle?: FileSystemFileHandle) {
    const parsed = await readTranscript(file)
    if (!parsed.entries.length && (!handle || parsed.skipped > 0))
      throw Error('No supported messages found. Choose a Codex or Claude JSONL session.')
    const id = nextId.current++
    const task: Task = {
      id,
      title: file.name.replace(/\.jsonl?$/i, ''),
      repo,
      agent: parsed.agent,
      branch: file.name,
      source: 'Transcript',
      entries: parsed.entries,
      stage: parsed.stage,
      seconds: 0,
      following: !!handle,
    }
    if (handle) handles.current.set(id, { handle, modified: file.lastModified, size: file.size })
    setTasks((prev) => [task, ...prev])
    if (parsed.skipped) setWarning('Skipped ' + parsed.skipped + ' incomplete or invalid lines.')
    return task
  }
  async function send(
    task: Task,
    text: string,
    browser?: import('../../shared/contracts').PreviewGrant,
    retryReview?: boolean,
  ) {
    if (task.source === 'Codex') {
      const current = (row: Task) =>
        row.id === task.id &&
        row.job === task.job &&
        !row.following &&
        row.entries === task.entries &&
        row.stage === task.stage &&
        row.outcome === task.outcome
      if (
        launching.current.has(task.id) ||
        task.following ||
        task.outcome === 'paused' ||
        !persisted.current.some(current)
      )
        throw Error('This session has already moved on.')
      launching.current.add(task.id)
      try {
        const next = await run(
          {
            prompt: text,
            retryReview,
            browser,
            origin: { source: task.id, repo: task.repo, reporter: task.profile || task.agent },
            access: task.access!,
            model: task.model,
            side: task.side,
            effort: task.effort || 'medium',
          },
          task,
        )
        setTasks((rows) => {
          const active = rows.find(current)
          if (!active) return rows
          if (!retryReview) {
            const fresh = { ...next }
            // Operator edits made while the service was acknowledging the turn win.
            for (const key of [
              'acceptance',
              'evidence',
              'decision',
              'snooze',
              'failureNote',
              'repairProof',
              'visualDecision',
            ] as const)
              if (active[key] !== task[key]) delete fresh[key]
            return patchTask(rows, task.id, fresh)
          }
          const { job, startedAt, lastEvent, outcome, stage, entries, following, resumable, base } =
            next
          return patchTask(rows, task.id, {
            job,
            startedAt,
            lastEvent,
            outcome,
            stage,
            entries,
            following,
            resumable,
            base,
          })
        })
      } finally {
        launching.current.delete(task.id)
      }
      return
    }
    const messages: Entry[] = [
      { kind: 'user', text },
      reply(
        'Added your instruction to this local simulation. ' +
          (task.paused ? 'Resume the task to continue.' : 'I’ll include it in the next pass.'),
      ),
    ]
    update(task.id, {
      agent: 'Codex',
      decision: undefined,
      evidence: undefined,
      acceptance: task.acceptance?.map((c) => ({ ...c, done: false })),
      stage: task.stage === 'Review' ? 'Planning' : task.stage,
      entries: [
        ...task.entries.map((entry) => (entry.agent ? entry : { ...entry, agent: task.agent })),
        ...messages,
      ],
    })
  }
  function enqueue(
    title: string,
    prompt: string,
    repo: string,
    agent: RecordItem | string,
    playbook?: string,
    report?: string,
    draft?: Pick<
      Task,
      | 'delegation'
      | 'investigation'
      | 'references'
      | 'referenceReceipts'
      | 'instructions'
      | 'parent'
      | 'automation'
    >,
  ) {
    const queued: Task = {
      id: nextId.current++,
      createdAt: Date.now(),
      title,
      repo,
      ...(typeof agent === 'string' ? { profile: agent } : identity(agent)),
      playbook,
      instructions: playbook ? '' : prompt,
      ...draft,
      report,
      agent: 'Codex',
      stage: 'Queued',
      dispatchId: crypto.randomUUID(),
      seconds: 0,
      paused: true,
      branch: repo,
      source: 'Local',
      entries: [{ kind: 'user', text: prompt }],
    }
    setTasks((prev) => [queued, ...prev])
    return queued
  }
  function retry(task: Task) {
    const queued: Task = {
      id: nextId.current++,
      createdAt: Date.now(),
      title: task.title,
      repo: task.repo,
      profile: task.profile,
      profileId: task.profileId,
      profileRole: task.profileRole,
      playbook: task.playbook,
      report: task.report,
      instructions: task.instructions,
      delegation: task.delegation,
      investigation: task.investigation,
      references: task.references,
      branch: task.repo,
      stage: 'Queued',
      agent: 'Codex',
      source: 'Local',
      paused: true,
      seconds: 0,
      entries: [{ kind: 'user', text: task.instructions ?? task.title }],
      dispatchId: crypto.randomUUID(),
      replaces: task.id,
      requires: task.requires,
      acceptance: task.acceptance?.map((check) => ({ ...check, done: false })),
    }
    setTasks((prev) => queueRetry(prev, task, queued))
    return queued
  }
  function scheduleChange(task: Task, action: ScheduleAction) {
    if (launching.current.has(task.id)) return
    setTasks((prev) => changeOccurrence(prev, task, action))
  }
  function finish(task: Task) {
    handles.current.delete(task.id)
    update(task.id, { stage: 'Done', paused: false, following: false })
  }
  function samples(enable: boolean) {
    setTasks((prev) =>
      enable
        ? [...prev, ...initialTasks.filter((t) => !prev.some((row) => row.id === t.id))]
        : prev.filter((t) => t.source !== 'Demo'),
    )
  }
  return {
    tasks,
    samples,
    control,
    enqueue,
    deliver,
    scheduleChange,
    retry,
    update,
    create,
    controlSession,
    open,
    send,
    finish,
    approve,
    sendReviewNote,
    warning,
    setWarning,
  }
}
