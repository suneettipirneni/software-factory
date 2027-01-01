import { memoryIntent, resolveMemory } from '../../shared/production/memoryConversation'
import { useProjectWork } from '../production/ProjectWork'
import { fromTask } from '../goals/origins'
import { sessionBrief } from '../goals/sessionBrief'
import { standaloneSession } from '../tasks/taskCollection'
import { recordedWrites, ShellWrites } from './ShellWrites'
import type { TranscriptJump } from '../team/transcriptJump'
import { browserContext, localLink, linkInPrompt } from '../workspace/chatBrowser'
import type { BrowserChat } from '../workspace/useChatBrowser'
import { assignmentFor } from '../goals/assignment'
import { ReviewBrief } from './ReviewBrief'
import { useRepairChanges } from './useRepairChanges'
import { scheduleAction, type ScheduleAction } from '../workspace/runHistory'
import { workLink } from '../team/workLinks'
import { Link2 } from 'lucide-react'
import { sessionCode } from '../../shared/sessionCode.ts'
import { taskName } from '../tasks/identity.ts'
import { DependencyLinks } from '../workspace/Dependencies'
import { CiInvestigationCard } from '../tasks/CiInvestigationCard'
import { SessionReferences } from '../workspace/SessionReferences'
import { canRetry } from '../tasks/retryDelivery'
import { Dialog } from '../ui'
import { blockers } from '../../shared/deliveries'
import { motion } from 'motion/react'
import { useLayoutEffect, useMemo, useEffect, useCallback, lazy, Suspense, useState } from 'react'
import {
  Target,
  CornerUpRight,
  Globe,
  ClipboardList,
  Layers,
  Archive,
  MessagesSquare,
  Maximize2,
  Minimize2,
  BookOpen,
  Copy,
  Download,
  Ellipsis,
  GitBranch,
  Paperclip,
  Pause,
  Play,
  Search,
  Square,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from '@/components/ai-elements/prompt-input'
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
  InputGroupButton,
} from '@/components/ui/input-group'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Commands } from './Commands'
import { copy } from './copy'
import { Menu } from '../ui'
import type { Task } from '../tasks/types'
import type { ReviewCursor } from './patchIndex'
import { deliveryState, nextReview } from './delivery'
import { SideChat } from './SideChat'
import { useSteering } from './useSteering'
import { connected } from '../workspace/storage'
import { sessionControl, type SessionCommand } from '../tasks/sessionControl'
import { Status } from '../tasks/Status'
import { Log } from './Log'
import './review.css'
import { reviewDraft } from './reviewNotes'
import { Review } from './Review'

const Changes = lazy(() => import('./Changes'))
const drafts = new Map<number, string>()
export function Inspector({
  browserChat,
  toggleBrowser,
  browserOpen,
  openLatestRun,
  checkoutProject,
  checkoutDirectory,
  followOnFloor,
  discussTask,
  openSourceMessage,
  goals,
  revise,
  sendDemoNote,
  queue,
  inspectCheckout,
  openGoals,
  planGoal,
  create,
  references,
  tasks: inbox,
  task,
  close,
  change,
  scheduleChange,
  approve,
  finish,
  send,
  controlSession,
  retry,
  duplicate,
  saveBook,
  initialTab,
  jump,
  friction,
  wide,
  setWide,
  openTask,
}: {
  browserChat?: BrowserChat
  toggleBrowser: () => void
  browserOpen: boolean
  openLatestRun?: () => void
  checkoutProject?: string
  checkoutDirectory?: string
  followOnFloor?: () => void
  discussTask: (task: Task) => void
  openSourceMessage?: () => void
  sendDemoNote?: import('./demoFeedback').SendDemoNote
  revise?: (request: import('../../shared/reviewRevision').DeliveryRequest) => Promise<boolean>
  goals: import('../../shared/loops').Goal[]
  queue: number[] | undefined
  inspectCheckout?: () => void
  openGoals: () => void
  planGoal?: (brief: NonNullable<ReturnType<typeof sessionBrief>>) => void
  create: ReturnType<typeof import('../tasks/useTasks').useTasks>['create']
  references: import('../workspace/library').RecordItem[]
  tasks: Task[]
  task: Task
  openTask: (id: number) => void
  wide: boolean
  setWide: (v: boolean) => void
  close: () => void
  change: (p: Partial<Task>) => void
  scheduleChange: (task: Task, action: ScheduleAction) => void
  approve: (
    proof?: Task['repairProof'],
    visual?: import('../tasks/types').ReviewSignoff,
  ) => Promise<void>
  finish: (next?: Task, approved?: boolean) => void
  controlSession: ReturnType<typeof import('../tasks/useTasks').useTasks>['controlSession']
  send: ReturnType<typeof import('../tasks/useTasks').useTasks>['send']
  retry: () => void
  duplicate: () => void
  saveBook: () => void
  initialTab: string
  jump?: TranscriptJump
  friction: () => void
}) {
  const [tab, setTab] = useState(initialTab)
  const [cursor, navigatePatch] = useState<ReviewCursor>({
    phase: 'browse',
    filter: 'All revisions',
  })
  const [search, setSearch] = useState(false)
  const [query, setQuery] = useState('')
  const [handled, setHandled] = useState<TranscriptJump>()
  const pendingJump = jump && jump !== handled ? jump : undefined
  useLayoutEffect(() => {
    if (!pendingJump) return
    setSearch(false)
    setQuery('')
    setTab('Transcript')
  }, [pendingJump])

  const [text, write] = useState(() => drafts.get(task.id) || '')
  const setText = useCallback(
    (value: string) => {
      write(value)
      if (value) drafts.set(task.id, value)
      else drafts.delete(task.id)
    },
    [task.id],
  )
  const quote = useCallback(
    (value: string) => {
      setText(
        (drafts.get(task.id)?.trimEnd() ? drafts.get(task.id)?.trimEnd() + '\n\n' : '') +
          value
            .split('\n')
            .map((line) => '> ' + line)
            .join('\n') +
          '\n\n',
      )
      document.querySelector<HTMLTextAreaElement>('.inspector textarea[name=message]')?.focus()
    },
    [setText, task.id],
  )
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'l' && tab === 'Transcript') {
        const selection = window.getSelection()
        const log = document.querySelector('.inspector .log')
        if (
          selection?.toString().trim() &&
          log?.contains(selection.anchorNode) &&
          log.contains(selection.focusNode) &&
          document.querySelector('.inspector textarea[name=message]')
        ) {
          e.preventDefault()
          quote(selection.toString().trim())
          selection.removeAllRanges()
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
        e.preventDefault()
        setSearch(true)
        setTab('Transcript')
      }
      if (e.key === 'Escape' && search) {
        e.preventDefault()
        setSearch(false)
        setQuery('')
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [search, tab, quote])
  const [file, setFile] = useState<{ name: string; content: string }>()
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<{ job: string; action: SessionCommand }>()
  const control = sessionControl(task)
  const paused = control === 'paused'
  const command =
    pending &&
    pending.job === task.job &&
    (pending.action === 'pause'
      ? task.following
      : pending.action === 'resume'
        ? paused
        : task.following || paused)
      ? pending.action
      : undefined
  async function perform(action: SessionCommand) {
    if (!task.job || command) return
    const started = { job: task.job, action }
    setPending(started)
    try {
      await controlSession(task, action)
    } catch (e) {
      setPending((current) => (current === started ? undefined : current))
      toast.error(e instanceof Error ? e.message : 'Could not ' + action + ' this session.')
    }
  }
  // A filtered review queue may span labels. Related work always stays in the session's project.
  const tasks = useMemo(() => inbox.filter((t) => t.repo === task.repo), [inbox, task.repo])
  const delivery = useMemo(() => deliveryState(task, tasks, goals), [task, tasks, goals])
  const repair = useRepairChanges(delivery.task, goals, checkoutDirectory, (file) => {
    navigatePatch({ phase: 'browse', filter: 'Latest only', file })
    setTab('Changes')
  })
  const { view: reviewTask, status: repairStatus } = repair
  const diffs = useMemo(
    () => reviewTask.entries.filter((e) => e.kind === 'diff'),
    [reviewTask.entries],
  )
  const writes = useMemo(
    () => (repairStatus ? [] : recordedWrites(reviewTask)),
    [repairStatus, reviewTask],
  )
  const notes = reviewDraft(delivery.task)
  const [confirmRetry, confirm] = useState(false)
  const replacement = tasks.find((t) => t.replaces === task.id)
  const retryable = canRetry(task) && !replacement
  const waiting = blockers(task, tasks)
  const blocked = waiting.length > 0
  const action = scheduleAction(task)
  const { desk: work, openTicket, linkScope } = useProjectWork()
  const brief = planGoal && checkoutProject ? sessionBrief(task, checkoutProject) : undefined
  const done = task.stage === 'Done',
    codex = task.source === 'Codex',
    live = codex && task.following
  const continueChat =
    done &&
    standaloneSession(task) &&
    task.outcome === 'completed' &&
    task.resumable &&
    !replacement
  const retryReview =
    codex &&
    task.job &&
    task.resumable &&
    !live &&
    task.stage === 'Review' &&
    (task.outcome === 'failed' || task.outcome === 'stopped') &&
    task.entries.at(-1)?.reviewRetry
  const steerable = live && !command && task.job && task.steerableJob === task.job && !file
  const memory = steerable ? memoryIntent(text) : undefined
  const preview =
    memory && work.data?.experience && resolveMemory(memory, work.data.experience.preferences)
  const clearDraft = useCallback(
    (sent: string) => {
      if (drafts.get(task.id) === sent) setText('')
    },
    [task.id, setText],
  )
  const deliver = useSteering(task, clearDraft)
  async function steer() {
    if (!steerable || blocked || busy) return
    setBusy(true)
    try {
      await deliver(text)
    } finally {
      setBusy(false)
    }
  }
  const log = () =>
    task.entries
      .map((e) =>
        [e.kind === 'assistant' ? task.agent : e.kind, e.text, e.detail].filter(Boolean).join('\n'),
      )
      .join('\n\n')
  function download() {
    const url = URL.createObjectURL(new Blob([log()], { type: 'text/plain' }))
    const link = document.createElement('a')
    link.href = url
    link.download = sessionCode(task.id) + '.txt'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 500)
  }
  const attachment = browserChat?.attachment
  const localUrl = browserChat?.eligible && !attachment ? linkInPrompt(text) : undefined
  const mention = browserChat?.eligible && !attachment && /(?:^|\s)@browser\b/i.test(text)
  const ready =
    !browserChat?.recovery && !mention && (!!text.trim() || !!file || !!attachment?.comments.length)
  function openLocal(url: string, share: boolean) {
    if (!browserOpen) toggleBrowser()
    void browserChat?.open(url, share)
  }
  async function submit() {
    if (busy || live || paused || blocked || !ready) return
    setBusy(true)
    try {
      await send(
        task,
        [text.trim(), browserContext(attachment), file && file.name + '\n' + file.content]
          .filter(Boolean)
          .join('\n\n'),
        attachment?.grant,
      )
      clearDraft(text)
      setFile((current) => (current === file ? undefined : current))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to send')
    } finally {
      setBusy(false)
    }
  }
  return (
    <aside className={'inspector' + (wide ? ' wide' : '')} aria-label="Session details">
      <header data-slot="sheet-header" className="flex flex-col">
        <div className="flex flex-wrap items-center gap-2">
          <Status task={task} />
          <div className="flex-1" />
          {(control === 'running' || paused) && (
            <Button
              size="sm"
              variant={paused ? 'default' : 'outline'}
              onKeyDown={(e) => {
                if (e.repeat) e.preventDefault()
              }}
              disabled={!!command || busy || (paused && blocked)}
              onClick={() => void perform(paused ? 'resume' : 'pause')}
            >
              {paused ? <Play /> : <Pause />}
              {command === 'resume'
                ? 'Resuming…'
                : command === 'pause'
                  ? 'Pausing…'
                  : paused
                    ? 'Resume'
                    : 'Pause'}
            </Button>
          )}
          {live || paused ? (
            <Button
              size="sm"
              variant="outline"
              onKeyDown={(e) => {
                if (e.repeat) e.preventDefault()
              }}
              disabled={!!command}
              onClick={() => void perform('stop')}
            >
              <Square data-icon="inline-start" />
              {command === 'stop' ? 'Stopping…' : 'Stop'}
            </Button>
          ) : (
            !done &&
            !codex &&
            task.stage !== 'Queued' &&
            (task.stage !== 'Review' || task.following) &&
            (task.source !== 'Transcript' || task.following) && (
              <Button
                variant="outline"
                size="icon"
                title={task.paused ? 'Resume' : 'Pause'}
                onClick={() => change({ paused: !task.paused })}
              >
                {task.paused ? <Play /> : <Pause />}
              </Button>
            )
          )}
          {browserChat && (
            <Button
              type="button"
              variant={browserOpen ? 'secondary' : 'ghost'}
              size="icon"
              aria-pressed={browserOpen}
              title={browserOpen ? 'Hide browser' : 'Open browser beside chat'}
              aria-label={browserOpen ? 'Hide browser' : 'Open browser beside chat'}
              onClick={toggleBrowser}
            >
              <Globe />
            </Button>
          )}
          {connected && !task.side && task.repo === checkoutProject && (
            <SideChat task={task} tasks={tasks} send={send} create={create} openTask={openTask} />
          )}
          <Button
            className="expand-chat"
            title={wide ? 'Dock session' : 'Expand session'}
            variant="ghost"
            size="icon"
            onClick={() => setWide(!wide)}
          >
            {wide ? <Minimize2 /> : <Maximize2 />}
          </Button>
          <Menu label="Session actions" icon trigger={<Ellipsis />}>
            {work.data?.tickets
              .filter((t) => fromTask(t, task, work.project))
              .map((t) => (
                <DropdownMenuItem key={t.id} onSelect={() => openTicket(t.id)}>
                  <Target />
                  Open goal · {t.title}
                </DropdownMenuItem>
              ))}
            {brief && planGoal && (
              <DropdownMenuItem onSelect={() => planGoal(brief)}>
                <Target />
                Plan goal from session
              </DropdownMenuItem>
            )}
            {followOnFloor && task.stage !== 'Done' && (
              <DropdownMenuItem onSelect={followOnFloor}>
                <Layers />
                Follow on factory floor
              </DropdownMenuItem>
            )}
            {!task.side && task.source !== 'Transcript' && (
              <DropdownMenuItem onSelect={() => discussTask(task)}>
                <MessagesSquare />
                Open team thread
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onSelect={() => {
                setSearch(true)
                setTab('Transcript')
              }}
            >
              <Search />
              Find in transcript
            </DropdownMenuItem>
            {!task.side && !task.handoff?.channel.startsWith('@') && (
              <DropdownMenuItem
                onSelect={() => copy(workLink(linkScope(task.repo), sessionCode(task.id)))}
              >
                <Link2 />
                Copy session link
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => copy(log())}>
              <Copy />
              Copy transcript
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={download}>
              <Download />
              Download transcript
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={friction}>Log friction</DropdownMenuItem>
            <DropdownMenuItem onSelect={saveBook}>
              <BookOpen />
              Save as playbook
            </DropdownMenuItem>
            {retryable && (
              <DropdownMenuItem onSelect={() => confirm(true)}>Queue replacement</DropdownMenuItem>
            )}
            <DropdownMenuItem disabled={task.stage === 'Queued' && blocked} onSelect={duplicate}>
              <Copy />
              Duplicate as draft
            </DropdownMenuItem>
            {action && (
              <DropdownMenuItem onSelect={() => scheduleChange(task, action)}>
                <Archive />
                {action === 'skip' ? 'Skip this run' : 'Restore to queue'}
              </DropdownMenuItem>
            )}
            {!action && !done && !live && !paused && !(task.report && task.stage === 'Queued') && (
              <DropdownMenuItem onSelect={() => finish()}>
                <Archive />
                Mark complete
              </DropdownMenuItem>
            )}
          </Menu>

          <Button onClick={close} title="Close session" variant="ghost" size="icon">
            <X />
          </Button>
        </div>
        <h2 data-slot="sheet-title">{task.title}</h2>
        <div data-slot="sheet-description" className="flex items-center gap-2">
          <span className="shrink-0 font-mono">{sessionCode(task.id)}</span>
          <GitBranch />
          <span className="truncate">{task.branch}</span> ·{' '}
          <span className="truncate">
            {codex
              ? [task.access, task.model, task.effort].filter(Boolean).join(' · ')
              : task.source === 'Transcript'
                ? 'Read-only'
                : task.source === 'Demo'
                  ? 'Demo'
                  : action === 'restore'
                    ? 'Skipped'
                    : task.stage === 'Queued'
                      ? 'Queued'
                      : 'Simulation'}
          </span>
          <SessionReferences task={task} notes={references} />
        </div>
        {task.replaces && (
          <Button size="xs" variant="ghost" onClick={() => openTask(task.replaces!)}>
            Previous attempt · {sessionCode(task.replaces)}
          </Button>
        )}
        {replacement && (
          <Button size="xs" variant="ghost" onClick={() => openTask(replacement.id)}>
            Replacement · {sessionCode(replacement.id)}
          </Button>
        )}
        {confirmRetry && retryable && (
          <Dialog decision title="Queue a replacement?" close={() => confirm(false)}>
            <p>
              Keep {sessionCode(task.id)} in History and move its queued dependents to a new
              attempt. Checks will need fresh evidence. This will not start Codex.
            </p>
            <div className="flex gap-2 justify-end">
              <Button variant="ghost" onClick={() => confirm(false)}>
                Cancel
              </Button>
              <Button onClick={retry}>Queue replacement</Button>
            </div>
          </Dialog>
        )}
        {!task.delegation &&
          task.parent &&
          tasks.some((t) => t.id === task.parent && t.repo === task.repo) && (
            <Button variant="link" size="xs" onClick={() => openTask(task.parent!)}>
              {task.side ? 'Side chat of' : 'Branched from'} {sessionCode(task.parent)}
            </Button>
          )}
        <DependencyLinks task={task} tasks={tasks} open={openTask} />
      </header>
      <Tabs className="min-h-0 flex-1" value={tab} onValueChange={setTab}>
        <TabsList variant="line" className="session-tabs">
          {['Transcript', 'Commands', 'Changes', 'Review'].map((name) => (
            <TabsTrigger value={name} key={name}>
              {name}
              {name === tab && (
                <motion.span
                  layoutId="session-tab"
                  className="tab-indicator"
                  transition={{ type: 'spring', stiffness: 520, damping: 42 }}
                />
              )}
              {name === 'Changes' && (
                <Badge variant="secondary">
                  {new Set([...diffs.map((e) => e.text), ...writes.map((w) => w.path)]).size}
                </Badge>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent
          value="Transcript"
          className="flex min-h-0 flex-col"
          onClickCapture={(e) => {
            if (
              !browserChat ||
              e.metaKey ||
              e.ctrlKey ||
              e.shiftKey ||
              e.altKey ||
              !(e.target instanceof Element)
            )
              return
            const link = e.target.closest('a[href]')
            const url = link && localLink(link.getAttribute('href') || '')
            if (!url) return
            e.preventDefault()
            e.stopPropagation()
            openLocal(url, false)
          }}
        >
          {search && (
            <InputGroup className="mx-4 w-auto">
              <InputGroupInput
                type="search"
                aria-label="Find in transcript"
                placeholder="Find in transcript…"
                value={query}
                autoFocus
                onChange={(e) => setQuery(e.target.value)}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  title="Close search"
                  onClick={() => {
                    setQuery('')
                    setSearch(false)
                  }}
                >
                  <X />
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          )}
          {task.investigation && (task.source === 'Codex' || task.stage === 'Queued') && (
            <div className="mx-3 max-h-[34dvh] shrink-0 overflow-y-auto">
              <CiInvestigationCard
                pin={task.investigation}
                phase={task.source === 'Codex' ? 'launched' : 'queued'}
              />
              {openLatestRun && (
                <Button type="button" size="xs" variant="link" onClick={openLatestRun}>
                  View latest run
                </Button>
              )}
            </div>
          )}
          <Log
            jump={!query ? pendingJump : undefined}
            handled={setHandled}
            tasks={tasks}
            assignment={assignmentFor(task, goals, tasks)}
            reviewBrief={
              task.goal && (
                <ReviewBrief task={task} tasks={tasks} goals={goals} openTask={openTask} />
              )
            }
            openSourceMessage={openSourceMessage}
            openTask={openTask}
            discussTask={!task.side && task.source !== 'Transcript' ? discussTask : undefined}
            quote={
              (!done || continueChat) &&
              task.source !== 'Transcript' &&
              task.stage !== 'Queued' &&
              !paused &&
              (!codex || live || task.resumable)
                ? quote
                : undefined
            }
            task={task}
            key={query}
            query={query}
          />
          {retryReview && (
            <Button
              className="mx-3 mb-2 self-start"
              variant="outline"
              onKeyDown={(e) => {
                if (e.repeat) e.preventDefault()
              }}
              disabled={busy || blocked}
              onClick={async () => {
                setBusy(true)
                try {
                  await send(task, 'Retry independent review', undefined, true)
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : 'Could not retry review')
                } finally {
                  setBusy(false)
                }
              }}
            >
              Retry independent review
            </Button>
          )}
        </TabsContent>
        <TabsContent value="Commands" className="overflow-auto p-4">
          <Commands entries={task.entries} />
        </TabsContent>
        <TabsContent value="Changes" className="changes">
          {repairStatus}
          {!!writes.length && <ShellWrites writes={writes} mixed={!!diffs.length} />}
          {(!!diffs.length || !writes.length) && (
            <Suspense fallback={<p className="p-4">Loading changes…</p>}>
              <Changes
                entries={diffs}
                task={reviewTask}
                change={change}
                cursor={cursor}
                navigate={navigatePatch}
              />
            </Suspense>
          )}
        </TabsContent>
        <TabsContent value="Review" className="overflow-auto">
          <Review
            revise={revise}
            sendDemoNote={sendDemoNote}
            goal={goals.find((g) => g.id === task.goal && g.repo === task.repo)}
            repairStatus={repairStatus}
            locate={(note) => {
              navigatePatch({ phase: 'thread', note })
              setTab('Changes')
            }}
            tasks={tasks}
            goalBlock={delivery.blocked}
            inspectCheckout={inspectCheckout}
            openGoals={openGoals}
            next={nextReview(task, inbox, goals, queue)}
            waiting={waiting}
            go={setTab}
            task={reviewTask}
            change={change}
            repairBlock={repair.block}
            approve={async (visual) => {
              try {
                await approve(repair.proof, visual)
              } catch (error) {
                repair.reject?.(error instanceof Error ? error.message : 'Approval was not saved.')
                throw error
              }
            }}
            finish={(next) => finish(next, true)}
          />
        </TabsContent>
      </Tabs>
      {(tab === 'Transcript' || done) && (
        <footer>
          {paused ? (
            <span role="status" className="text-xs text-muted-foreground">
              {task.pauseReason === 'shutdown'
                ? 'Paused when the app closed. Resume to continue.'
                : 'This session stays paused until you resume it.'}
              {task.browser && ' Browser access ends on pause. Reattach it if needed.'}
            </span>
          ) : done && !(continueChat && tab === 'Transcript') ? (
            <Button
              variant="outline"
              disabled={!!replacement}
              onClick={() =>
                action === 'restore'
                  ? scheduleChange(task, action)
                  : change({ stage: 'Review', decision: undefined, repairProof: undefined })
              }
            >
              {action === 'restore' ? 'Restore to queue' : 'Reopen for review'}
            </Button>
          ) : task.stage === 'Queued' ? (
            <Button onClick={duplicate} disabled={blocked}>
              {blocked ? 'Waiting for approval' : 'Review and launch'}
            </Button>
          ) : task.source === 'Transcript' ? (
            <span>{task.following ? 'Following local file' : 'Imported snapshot'} · Read-only</span>
          ) : codex && !live && !task.resumable ? (
            retryable ? (
              <Button onClick={() => confirm(true)}>Queue replacement</Button>
            ) : task.recoveredJob && task.recoveredJob === task.job ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-36 flex-1 text-xs text-muted-foreground">
                  Recovered transcript. The original Codex thread may have moved on.
                </span>
                <Button size="sm" onClick={duplicate}>
                  Open as new draft
                </Button>
              </div>
            ) : (
              <Button onClick={duplicate}>Retry as new session</Button>
            )
          ) : (
            <PromptInput
              onSubmit={submit}
              accept="text/*"
              maxFiles={0}
              onError={() => toast.error('Use the paperclip to attach a text file.')}
            >
              {browserChat && (localUrl || mention) && (
                <div className="flex w-full min-w-0 flex-wrap items-center gap-1 px-2 pt-2 text-xs">
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    disabled={busy || browserChat.navigation.phase === 'opening'}
                    onClick={() => {
                      if (localUrl) openLocal(localUrl, true)
                      else if (!browserOpen) toggleBrowser()
                      else document.querySelector<HTMLInputElement>('.preview-app input')?.focus()
                    }}
                  >
                    <Globe />
                    {browserChat.navigation.phase === 'opening'
                      ? 'Opening…'
                      : localUrl
                        ? 'Open & attach'
                        : 'Open browser'}
                  </Button>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    {localUrl ? new URL(localUrl).host : 'Attach a local page for this turn'}
                  </span>
                </div>
              )}
              {attachment && browserChat && (
                <div className="grid w-full min-w-0 gap-1 px-2 pt-2 text-xs">
                  <div className="flex min-w-0 items-center gap-1 rounded-md bg-primary/10 px-2 text-primary">
                    <Globe className="size-3.5 shrink-0" />
                    <button
                      type="button"
                      className="min-w-0 flex-1 truncate text-left"
                      onClick={() => {
                        if (!browserOpen) toggleBrowser()
                      }}
                    >
                      {new URL(attachment.grant.frame.url).host} ·{' '}
                      {browserChat.recovery
                        ? 'Review browser before sending'
                        : 'Codex can control this turn'}
                    </button>
                    <Button
                      type="button"
                      disabled={busy}
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Detach browser"
                      onClick={browserChat.detach}
                    >
                      <X />
                    </Button>
                  </div>
                  <div className="scroll-fade-y max-h-24 overflow-y-auto">
                    {attachment.comments.map((c, i) => (
                      <div className="flex items-center gap-2 px-2" key={i}>
                        <span className="text-primary">{i + 1}</span>
                        <span className="min-w-0 flex-1 truncate" title={c.text}>
                          {c.text}
                        </span>
                        <Button
                          type="button"
                          disabled={busy || !!browserChat.recovery}
                          variant="ghost"
                          size="icon-xs"
                          aria-label={'Remove browser comment ' + (i + 1)}
                          onClick={() => browserChat.remove(i)}
                        >
                          <X />
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {preview && (
                <div
                  role="status"
                  className="max-h-[18dvh] overflow-auto px-3 pt-2 text-xs wrap-anywhere text-muted-foreground"
                >
                  {preview.phase === 'rejected'
                    ? 'Steer only · ' + preview.reason
                    : preview.phase === 'choose'
                      ? 'Steer only · Specify the exact note or choose one in Team.'
                      : preview.phase === 'list'
                        ? 'Saved notes · Steering still sends your question to the agent'
                        : preview.phase === 'forget'
                          ? 'Steer and forget · ' + preview.original.text
                          : 'Steer and ' +
                            (preview.phase === 'save' ? 'remember' : 'update') +
                            ' · ' +
                            (preview.note.scope === 'project'
                              ? 'This project'
                              : 'Across projects') +
                            ' · ' +
                            preview.note.text}
                  {(preview.phase === 'choose' || preview.phase === 'list') &&
                    preview.notes.map((n) => (
                      <p key={n.id}>
                        {n.scope === 'project' ? 'This project' : 'Across projects'} · {n.text}
                      </p>
                    ))}
                </div>
              )}
              <PromptInputBody>
                <PromptInputTextarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  aria-label="Message"
                  placeholder={
                    steerable
                      ? 'Guide this turn, or draft a follow-up…'
                      : live
                        ? 'Draft a follow-up…'
                        : codex
                          ? 'Send a follow-up…'
                          : 'Message simulation…'
                  }
                />
              </PromptInputBody>
              <PromptInputFooter>
                <PromptInputTools>
                  <Button asChild variant="ghost" size="icon">
                    <label className="relative">
                      <Paperclip />
                      <input
                        type="file"
                        className="absolute inset-0 w-full opacity-0"
                        aria-label="Attach text file"
                        onChange={async (e) => {
                          const f = e.target.files?.[0]
                          if (!f) return
                          if (f.size > 32000) {
                            toast.error('Choose a text file under 32 KB.')
                            return
                          }
                          const content = await f.text()
                          if (content.includes('\0')) {
                            toast.error('Choose a text file.')
                            return
                          }
                          setFile({ name: f.name, content })
                        }}
                      />
                    </label>
                  </Button>
                  {!!references.length && (
                    <Menu icon label="Insert knowledge" trigger={<BookOpen />}>
                      {references.map((ref) => (
                        <DropdownMenuItem
                          key={ref.id}
                          onSelect={() => {
                            const value = [
                              text.trimEnd(),
                              'Reference · ' +
                                ref.name +
                                ' (v' +
                                ((ref.history?.length || 0) + 1) +
                                ')\n' +
                                ref.body,
                            ]
                              .filter(Boolean)
                              .join('\n\n')
                            if (value.length > 30000) {
                              toast.error('Reference is too long for this reply.')
                              return
                            }
                            setText(value)
                            requestAnimationFrame(() =>
                              document
                                .querySelector<HTMLTextAreaElement>(
                                  '.inspector textarea[name=message]',
                                )
                                ?.focus(),
                            )
                          }}
                        >
                          {ref.name}
                        </DropdownMenuItem>
                      ))}
                    </Menu>
                  )}
                  {file ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-w-0 shrink"
                      aria-label={'Remove attachment ' + file.name}
                      title={'Remove attachment ' + file.name}
                      onClick={() => setFile(undefined)}
                    >
                      <span className="max-w-32 truncate">{file.name}</span>
                      <X data-icon="inline-end" />
                    </Button>
                  ) : (
                    <span className="composer-profile truncate" title={taskName(task)}>
                      {!codex && 'Simulation · '}
                      {taskName(task)}
                    </span>
                  )}
                  {notes && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="composer-notes"
                      aria-label="Use notes"
                      disabled={text.includes(notes)}
                      title="Insert open review notes"
                      onClick={() => setText([text.trim(), notes].filter(Boolean).join('\n\n'))}
                    >
                      <ClipboardList aria-hidden />
                      <span>Use notes</span>
                    </Button>
                  )}
                </PromptInputTools>
                {steerable ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy || blocked || !text.trim()}
                    onClick={steer}
                    title="Send instructions to the current turn without starting a new one"
                  >
                    <CornerUpRight />
                    {busy ? 'Sending…' : 'Steer'}
                  </Button>
                ) : (
                  <PromptInputSubmit
                    disabled={blocked || !!live || busy || !ready}
                    aria-label={codex ? 'Send to Codex' : 'Send to simulation'}
                  />
                )}
              </PromptInputFooter>
            </PromptInput>
          )}
        </footer>
      )}
    </aside>
  )
}
