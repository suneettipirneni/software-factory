import { useInheritedModel } from '../workspace/inheritedModel'
import { Lightbox } from '@/components/ui/lightbox'
import { Dialog as MediaDialog, DialogTrigger as MediaTrigger } from '@/components/ui/dialog'
import { linkInPrompt } from '../workspace/chatBrowser'
import { openLocalPage, grantFor } from '../workspace/openLocalPage'
import { CiInvestigationCard } from './CiInvestigationCard'
import { CompareInvestigation } from './CompareInvestigation'
import { DelegationCard } from '../team/DelegationCard'
import { withThreadContext } from '../team/delegate'
import { matchesInvestigation } from '../../shared/ciInvestigation'
import { sessionCode } from '../../shared/sessionCode.ts'
import { request } from '../workspace/storage'
import type { Preview } from '../../shared/browser'
import { RunnerNotice } from '../workspace/RunnerNotice'
import type { ConnectionCheck } from './codex'
import { assignedAgent, identity } from './identity'
import { agentRole, canAgentWrite, resolveAgent } from '../../shared/pipelines'
import { staffProject } from '../../shared/production/staffing'
import { useProjectWork } from '../production/ProjectWork'
import { withHandoff } from '../workspace/handoff'
import { blockers } from '../../shared/deliveries'
import { useState, useRef, useEffect } from 'react'
import { FileUp, Radio, Terminal, ListPlus, ArrowUpRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FieldGroup, Field, FieldLabel, FieldDescription, FieldSet } from '@/components/ui/field'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsTrigger, TabsList } from '@/components/ui/tabs'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible'
import { Dialog, Choice } from '../ui'
import type { Draft, Library, RecordItem } from '../workspace/library'
import { composePrompt } from '../workspace/buildPrompt'
import {
  referenceSelection,
  promptProblem,
  type ReferenceSource,
} from '../workspace/referenceAudit'
import { ReferencePicker } from './ReferencePicker'
import { SessionReferences } from '../workspace/SessionReferences'
import type { Connection } from './codex'
import type { Task } from './types'
import { PendingSession, type useTasks } from './useTasks'

type Operation =
  | { phase: 'editing' | 'submitting' | 'resolving' | 'refreshing' | 'checking-preview' }
  | { phase: 'uncertain'; session: PendingSession; issue?: string }
  | { phase: 'failed'; message: string; canRefresh: boolean }

type FilePicker = () => Promise<FileSystemFileHandle[]>
function investigationPhase(operation: Operation, edited: boolean) {
  switch (operation.phase) {
    case 'submitting':
      return 'checking'
    case 'uncertain':
    case 'resolving':
      return operation.phase
    default:
      return edited ? 'edited' : 'draft'
  }
}
export function NewTask({
  close,
  repo,
  add,
  store,
  library,
  connection,
  runner,
  draft,
}: {
  close: () => void
  repo: string
  add: (task: Task) => void
  store: ReturnType<typeof useTasks>
  library: Library
  connection?: Connection
  runner: ConnectionCheck
  draft: Draft
}) {
  const inheritedModel = useInheritedModel()
  const unavailable = connection?.runnerStatus?.phase === 'unavailable' || !!runner.error
  const unbound = connection && connection.project !== repo
  const queued = store.tasks.find((t) => t.id === draft.queued)
  const [reattached, setReattached] = useState<Preview>()
  const [operation, transition] = useState<Operation>({ phase: 'editing' })
  const active = useRef<AbortController | null>(null)
  const failure = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if ((operation.phase === 'failed' || operation.phase === 'uncertain') && failure.current) {
      const target = failure.current.querySelector('button') ?? failure.current
      target.focus()
      target.scrollIntoView({ block: 'nearest' })
    }
  }, [operation])
  useEffect(() => () => active.current?.abort(), [])
  const busy = operation.phase !== 'editing' && operation.phase !== 'failed'
  const picker = (window as Window & { showOpenFilePicker?: FilePicker }).showOpenFilePicker
  const { desk } = useProjectWork()
  const staffing = desk.data?.staffing
  const agents = library
    .list('Agents')
    .filter((a) => !staffing?.excluded.includes(a.id) && (a.repo === undefined || a.repo === repo))
  const books = library.list('Playbooks')
  const notes = library.list('Knowledge')
  const [selectedId, selectAgent] = useState(() => assignedAgent(agents, queued || draft)?.id)
  // A replacement or changed profile must receive a fresh grant, even with the same ID.
  const [writeFor, allowWrite] = useState<RecordItem>()
  function assign(id?: string) {
    allowWrite(undefined)
    selectAgent(id)
  }
  function profile(name: string) {
    assign(resolveAgent(agents, name)?.id)
  }
  const [playbook, book] = useState(draft.playbook)
  const [title, setTitle] = useState(draft.title || '')
  const [instructions, setInstructions] = useState(draft.instructions || '')
  const browserUrl =
    !draft.browser &&
    !draft.queued &&
    !draft.automationId &&
    !draft.investigation &&
    !draft.delegation &&
    !unbound &&
    /(?:^|\s)@browser\b/i.test(instructions)
      ? linkInPrompt(instructions)
      : undefined
  const sharedPage = browserUrl && reattached?.url === browserUrl ? reattached : undefined
  const needsPreview = !!browserUrl && !sharedPage
  async function attachPage() {
    if (!browserUrl || active.current) return
    const controller = new AbortController()
    active.current = controller
    transition({ phase: 'checking-preview' })
    try {
      const page = await openLocalPage(browserUrl, () => !controller.signal.aborted)
      if (controller.signal.aborted || !page) return
      if (page.url !== browserUrl)
        throw Error('The app redirected. Check the final address in Browser before sharing it.')
      setReattached(page)
      transition({ phase: 'editing' })
    } catch (e) {
      if (!controller.signal.aborted)
        transition({
          phase: 'failed',
          message: e instanceof Error ? e.message : 'Cannot open this preview.',
          canRefresh: false,
        })
    } finally {
      active.current = null
    }
  }
  const investigation = queued?.investigation ?? draft.investigation
  const delegation = queued?.delegation ?? draft.delegation
  const [attached, attach] = useState<string[]>([])
  const brief = withThreadContext(instructions, draft.threadContext, attached)
  const preserved = useRef(instructions)
  const [restored, setRestored] = useState<string>()
  const edited = investigation && !matchesInvestigation(investigation, instructions)
  function editInstructions(text: string) {
    setRestored(undefined)
    if (investigation && matchesInvestigation(investigation, text)) preserved.current = text
    if (!draft.browser && linkInPrompt(text) !== browserUrl) setReattached(undefined)
    setInstructions(text)
  }
  const [context, setContext] = useState(draft.references ?? (draft.note ? [draft.note] : []))
  const [accepted, accept] = useState<string>()
  const [preview, rememberPreview] = useState<ReferenceSource>()
  const review = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (preview) review.current?.focus()
  }, [preview])
  const original = preview ?? queued ?? store.tasks.find((t) => t.id === draft.referenceSource)
  const selection = referenceSelection(notes, repo, context, original)
  const specialist = agents.find((a) => a.id === selectedId)
  const writable =
    !!specialist && canAgentWrite(agents, repo, identity(specialist), staffing?.excluded)
  const access = writable && writeFor === specialist ? 'Workspace write' : 'Read only'
  const builder =
    specialist && !writable
      ? staffProject(
          agents.filter((agent) => canAgentWrite(agents, repo, identity(agent))),
          [title, brief].join('\n'),
          desk.data?.experience?.stack ?? [],
          staffing,
        ).builders[0]
      : undefined
  const automation = library
    .list('Automations')
    .find((item) => item.repo === repo && item.id === draft.automationId && item.body === playbook)
  const manual = automation ? { id: automation.id, trigger: 'manual' as const } : undefined
  const recipe = books.find((b) => b.id === playbook)
  const pending = queued ? blockers(queued, store.tasks) : []
  const composition =
    specialist && composePrompt(title.trim(), brief, specialist, recipe, selection.selected)
  const prompt = composition && withHandoff(composition.prompt, queued, store.tasks)
  const problem =
    attached.length && brief.length > 15000
      ? 'Shorten your instructions or remove a Team excerpt to stay within 15,000 characters.'
      : selection.phase === 'blocked'
        ? selection.message
        : prompt && promptProblem(prompt)
  const canStart =
    !!prompt && !problem && !edited && (selection.phase !== 'review' || accepted === selection.key)
  async function perform(fn: () => Promise<Task>, withReferences = false) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    transition({ phase: operation.phase === 'uncertain' ? 'resolving' : 'submitting' })
    try {
      const task = await fn()
      if (!controller.signal.aborted) add(task)
    } catch (e) {
      if (controller.signal.aborted) return
      if (e instanceof PendingSession)
        transition({
          phase: 'uncertain',
          session: e,
          issue:
            operation.phase === 'uncertain'
              ? 'Still unable to confirm the original request.'
              : undefined,
        })
      else if (operation.phase === 'uncertain')
        transition({
          ...operation,
          issue: e instanceof Error ? e.message : 'Unable to confirm this request.',
        })
      else if (e instanceof Error && e.name === 'AbortError') transition({ phase: 'editing' })
      else
        transition({
          phase: 'failed',
          message: e instanceof Error ? e.message : 'Session failed.',
          canRefresh: withReferences,
        })
    } finally {
      active.current = null
    }
  }
  async function refreshPreview() {
    if (active.current || operation.phase !== 'failed' || !draft.browser) return
    const controller = new AbortController()
    active.current = controller
    transition({ phase: 'checking-preview' })
    try {
      const page = await request<Preview | null>('browser', { action: 'status' })
      if (controller.signal.aborted) return
      if (!page || page.id !== draft.browser.id)
        throw Error('The original preview closed. Choose Ask Codex on the new page.')
      if (page.controlled)
        throw Error('Wait for Codex to return control, then refresh the preview.')
      setReattached(page)
      transition({ phase: 'editing' })
    } catch (error) {
      if (!controller.signal.aborted)
        transition({
          phase: 'failed',
          message: error instanceof Error ? error.message : 'Preview unavailable.',
          canRefresh: operation.canRefresh,
        })
    } finally {
      active.current = null
    }
  }
  async function refresh() {
    if (active.current || operation.phase !== 'failed' || !operation.canRefresh || !composition)
      return
    const controller = new AbortController()
    active.current = controller
    transition({ phase: 'refreshing' })
    try {
      await library.refreshReferences(controller.signal)
      if (controller.signal.aborted) return
      rememberPreview({
        repo,
        references: context,
        referenceReceipts: composition.referenceReceipts,
        entries: [{ kind: 'user', text: composition.prompt }],
      })
      accept(undefined)
      transition({ phase: 'editing' })
    } catch (e) {
      if (!controller.signal.aborted)
        transition({
          phase: 'failed',
          message: e instanceof Error ? e.message : 'Refresh failed.',
          canRefresh: true,
        })
    } finally {
      active.current = null
    }
  }

  return (
    <Dialog
      title="New session"
      close={() => {
        if (!busy || operation.phase === 'uncertain') close()
      }}
    >
      <Tabs
        className="session-setup"
        defaultValue={connection || queued?.automation || queued?.report ? 'live' : 'demo'}
        onValueChange={() => {
          if (!busy) transition({ phase: 'editing' })
        }}
      >
        <TabsList className="w-full">
          <TabsTrigger value="live" disabled={busy}>
            Codex
          </TabsTrigger>
          <TabsTrigger
            value="demo"
            disabled={busy || !!investigation || !!queued?.report || !!queued?.automation}
          >
            Simulation
          </TabsTrigger>
          <TabsTrigger value="import" disabled={busy || !!draft.queued}>
            Follow transcript
          </TabsTrigger>
        </TabsList>
        {['live', 'demo'].map((tab) => (
          <TabsContent key={tab} value={tab}>
            {tab === 'live' && !connection ? (
              <Alert>
                <Terminal />
                <AlertDescription>
                  Start the local Codex runner with <code>pnpm run factory</code> and open its local
                  URL.
                </AlertDescription>
              </Alert>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  if (tab === 'live' && (unbound || unavailable || needsPreview)) return
                  if (!busy && canStart && !pending.length && title.trim() && specialist && prompt)
                    perform(
                      () =>
                        store.create(
                          {
                            browser:
                              tab !== 'live'
                                ? undefined
                                : sharedPage
                                  ? grantFor(sharedPage)
                                  : draft.browser && reattached
                                    ? grantFor(reattached)
                                    : draft.browser,
                            automation: tab === 'live' ? manual : undefined,
                            queueId: draft.queued,
                            parent: draft.parent,
                            title: title.trim(),
                            repo,
                            access:
                              tab === 'live' && access === 'Workspace write'
                                ? 'workspace-write'
                                : 'read-only',
                            model: specialist.model,
                            effort: specialist.effort || 'medium',
                            ...identity(specialist),
                            references: context,
                            referenceReceipts: composition?.referenceReceipts,
                            instructions: brief,
                            delegation,
                            investigation,
                            prompt,
                            playbook,
                          },
                          tab === 'live',
                        ),
                      tab === 'live' && context.length > 0,
                    )
                }}
              >
                <div
                  className="session-fields"
                  tabIndex={busy ? 0 : undefined}
                  role="region"
                  aria-label="Session settings"
                >
                  <FieldSet className="min-w-0" disabled={busy}>
                    <FieldGroup className="gap-4">
                      {tab === 'live' && <RunnerNotice runner={runner} />}
                      {(draft.browser || sharedPage) && tab === 'live' && (
                        <Alert>
                          <AlertDescription>
                            {reattached && (
                              <div role="status" className="flex items-center gap-2">
                                <MediaDialog>
                                  <MediaTrigger asChild>
                                    <button
                                      type="button"
                                      aria-label="Enlarge refreshed preview"
                                      className="cursor-zoom-in"
                                    >
                                      <img
                                        src={'data:image/jpeg;base64,' + reattached.image}
                                        alt="Refreshed browser preview"
                                        className="max-h-20 max-w-24 rounded border"
                                      />
                                    </button>
                                  </MediaTrigger>
                                  <Lightbox
                                    title={reattached.title || 'Local preview'}
                                    caption="Refreshed browser preview"
                                    media={{
                                      kind: 'image',
                                      url: 'data:image/jpeg;base64,' + reattached.image,
                                    }}
                                  />
                                </MediaDialog>
                                <div className="min-w-0 wrap-anywhere">
                                  <strong className="block text-foreground">
                                    {reattached.title || 'Local preview'}
                                  </strong>
                                  <span className="block">{new URL(reattached.url).origin}</span>
                                  Check this page before starting.
                                </div>
                              </div>
                            )}
                            Codex can see and interact with this local browser for this turn. Page
                            actions can change app data even with read-only file access. Take
                            control in Browser to revoke access.
                          </AlertDescription>
                        </Alert>
                      )}
                      {!!queued?.requires?.length && (
                        <Alert>
                          <AlertDescription>
                            {pending.length
                              ? 'Waiting for approval of ' +
                                pending.map((id) => sessionCode(id)).join(', ')
                              : 'Includes approved summaries and evidence from ' +
                                queued.requires.map((id) => sessionCode(id)).join(', ') +
                                '. Preview the instructions before starting.'}
                          </AlertDescription>
                        </Alert>
                      )}
                      {!specialist && (
                        <Alert>
                          <AlertDescription>
                            {queued?.profile || draft.profile || 'The assigned agent'} is
                            unavailable. Choose another Codex agent to continue.
                          </AlertDescription>
                        </Alert>
                      )}
                      {queued?.automation?.trigger === 'schedule' &&
                        queued.entries[0]?.text !== recipe?.body && (
                          <Alert>
                            <AlertDescription>
                              The playbook has changed since this run was queued. Preview the
                              current instructions before starting.
                              <Collapsible>
                                <CollapsibleTrigger asChild>
                                  <Button variant="outline" size="xs" type="button">
                                    Show original instructions
                                  </Button>
                                </CollapsibleTrigger>
                                <CollapsibleContent className="whitespace-pre-wrap max-h-36 overflow-auto">
                                  {queued.entries[0]?.text}
                                </CollapsibleContent>
                              </Collapsible>
                            </AlertDescription>
                          </Alert>
                        )}
                      {((playbook && !recipe) ||
                        context.some((id) => !notes.some((n) => n.id === id))) && (
                        <Alert>
                          <AlertDescription>
                            Some saved settings are unavailable. Review the selected agent and
                            preview the instructions before starting.
                          </AlertDescription>
                        </Alert>
                      )}
                      <Field>
                        <FieldLabel htmlFor={'title-' + tab}>Session title</FieldLabel>
                        <Input
                          id={'title-' + tab}
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          placeholder="What needs to change?"
                          required
                          maxLength={120}
                        />
                      </Field>
                      {delegation && (
                        <DelegationCard
                          source={delegation}
                          recipient={specialist?.name}
                          compose={{
                            options: draft.threadContext ?? [],
                            attached,
                            attach,
                          }}
                        />
                      )}
                      {investigation && (
                        <CiInvestigationCard
                          pin={investigation}
                          phase={investigationPhase(operation, !!edited)}
                          restore={() => {
                            setRestored(instructions)
                            setInstructions(preserved.current)
                          }}
                        />
                      )}
                      <Field>
                        <FieldLabel htmlFor={'task-' + tab}>Instructions</FieldLabel>
                        <Textarea
                          id={'task-' + tab}
                          value={instructions}
                          disabled={busy}
                          onChange={(e) => editInstructions(e.target.value)}
                          placeholder="Add requirements, constraints, and acceptance criteria…"
                          maxLength={15000}
                        />
                        {tab === 'live' && browserUrl && (
                          <div className="flex items-center gap-2 text-xs">
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                sharedPage ? setReattached(undefined) : void attachPage()
                              }
                            >
                              {sharedPage
                                ? 'Detach browser'
                                : operation.phase === 'checking-preview'
                                  ? 'Opening…'
                                  : 'Open & attach'}
                            </Button>
                            <span className="truncate">{new URL(browserUrl).host} · One turn</span>
                          </div>
                        )}
                        {edited && (
                          <FieldDescription>
                            Restore returns to the last instructions with the original CI details
                            intact.
                          </FieldDescription>
                        )}
                        {restored !== undefined && (
                          <FieldDescription>
                            Restored the last valid instructions.{' '}
                            <Button
                              type="button"
                              variant="link"
                              size="xs"
                              onClick={() => editInstructions(restored)}
                            >
                              Undo restore
                            </Button>
                          </FieldDescription>
                        )}
                      </Field>
                      <div className="grid grid-cols-2 gap-3">
                        <Field>
                          <FieldLabel>Codex agent</FieldLabel>
                          <Choice
                            label="Codex agent"
                            options={agents.map((a) => a.name)}
                            value={specialist?.name || ''}
                            onChange={profile}
                          />
                        </Field>
                        <Field>
                          <FieldLabel>Playbook</FieldLabel>
                          <Choice
                            label="Playbook"
                            value={recipe?.name || 'None'}
                            options={['None', ...books.map((b) => b.name)]}
                            onChange={(value) => {
                              const choice = books.find((b) => b.name === value)
                              book(choice?.id)
                              if (choice?.profile) profile(choice.profile)
                            }}
                          />
                        </Field>
                      </div>
                      {(notes.length > 0 || context.length > 0) && (
                        <ReferencePicker
                          notes={notes}
                          repo={repo}
                          brief={[title, instructions].join('\n')}
                          selected={context}
                          onChange={(ids) => {
                            accept(undefined)
                            if (!busy) setContext(ids)
                          }}
                        />
                      )}
                      {selection.phase === 'review' && (
                        <Alert className="reference-review" ref={review} tabIndex={-1}>
                          <div className="reference-review-heading">
                            <AlertTitle>Review updated knowledge</AlertTitle>
                            {original && (
                              <SessionReferences
                                task={original}
                                notes={notes}
                                compare
                                reviewIds={selection.changed.map(({ id }) => id)}
                              />
                            )}
                          </div>
                          <AlertDescription>
                            <ul id={'updated-references-' + tab} aria-label="Updated references">
                              {selection.changed.map(({ id, saved, note }) => (
                                <li key={id}>
                                  <span>{note?.name}</span>
                                  <span>
                                    {saved ? 'v' + saved.receipt.version : 'Unverified revision'} →
                                    v{(note?.history?.length ?? 0) + 1}
                                  </span>
                                </li>
                              ))}
                            </ul>
                            <FieldLabel>
                              <Checkbox
                                aria-describedby={'updated-references-' + tab}
                                checked={accepted === selection.key}
                                onCheckedChange={(v) =>
                                  accept(v === true ? selection.key : undefined)
                                }
                              />
                              Use current versions
                            </FieldLabel>
                          </AlertDescription>
                        </Alert>
                      )}
                      {tab === 'live' ? (
                        <Field>
                          <FieldLabel>
                            Access · {specialist?.model || inheritedModel} ·{' '}
                            {specialist?.effort || 'medium'} effort
                          </FieldLabel>
                          <Choice
                            label="Access"
                            value={access}
                            onChange={(value) =>
                              allowWrite(
                                writable && value === 'Workspace write' ? specialist : undefined,
                              )
                            }
                            options={writable ? ['Read only', 'Workspace write'] : ['Read only']}
                          />
                          {specialist && !writable && (
                            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <span>
                                {specialist.jobTitle || agentRole(specialist)} · Only Builders can
                                edit files.
                              </span>
                              {builder && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  className="h-auto max-w-full whitespace-normal wrap-anywhere"
                                  size="sm"
                                  disabled={busy}
                                  onClick={() => assign(builder.id)}
                                >
                                  Switch to {builder.name} · {builder.jobTitle || 'Builder'}
                                </Button>
                              )}
                            </div>
                          )}
                          <FieldDescription>
                            {unavailable ? (
                              'Drafts stay in this checkout until you start them.'
                            ) : unbound ? (
                              <>
                                This project is a session label. Choose its checkout in Projects
                                &amp; worktrees to launch Codex. You can still queue a draft.
                              </>
                            ) : (
                              <>
                                Runs with your local Codex account in{' '}
                                <strong>{connection?.cwd}</strong>.{' '}
                              </>
                            )}
                            {access !== 'Read only' &&
                              'This allows direct file changes before review.'}
                            {access !== 'Read only' &&
                              !draft.queued &&
                              !manual &&
                              ' Factory can run independent read-only reviews and make corrections with the same write access. These turns use Codex quota. You can stop at any time.'}
                          </FieldDescription>
                        </Field>
                      ) : (
                        <FieldDescription>
                          Local simulation in {repo}. No model requests or file changes.
                        </FieldDescription>
                      )}
                      <Collapsible>
                        <CollapsibleTrigger asChild>
                          <Button type="button" variant="outline">
                            Preview instructions
                          </Button>
                        </CollapsibleTrigger>
                        <CollapsibleContent className="max-h-44 overflow-auto whitespace-pre-wrap py-3">
                          {prompt}
                        </CollapsibleContent>
                      </Collapsible>
                      {problem && (
                        <Alert variant="destructive">
                          <AlertDescription>{problem}</AlertDescription>
                        </Alert>
                      )}
                    </FieldGroup>
                  </FieldSet>
                </div>
                <div className="launch-row">
                  {tab === 'live' && !draft.browser && !browserUrl && !draft.queued && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy || !canStart || !specialist || !title.trim()}
                      onClick={() => {
                        if (!canStart || !specialist || !prompt) return
                        const task = store.enqueue(
                          title.trim(),
                          prompt,
                          repo,
                          specialist,
                          playbook,
                          undefined,
                          {
                            instructions: brief,
                            delegation,
                            investigation,
                            references: context,
                            referenceReceipts: composition?.referenceReceipts,
                            parent: draft.parent,
                            automation: manual,
                          },
                        )
                        add(task)
                      }}
                    >
                      <ListPlus />
                      Add to queue
                    </Button>
                  )}
                  <Button
                    disabled={
                      busy ||
                      !canStart ||
                      !specialist ||
                      !!pending.length ||
                      !title.trim() ||
                      (tab === 'live' && (unbound || unavailable || needsPreview))
                    }
                  >
                    {operation.phase === 'resolving'
                      ? 'Confirming launch…'
                      : operation.phase === 'submitting' && investigation
                        ? 'Verifying CI…'
                        : tab === 'live'
                          ? 'Run with Codex'
                          : 'Start simulation'}{' '}
                    <ArrowUpRight />
                  </Button>
                </div>
              </form>
            )}
          </TabsContent>
        ))}
        <TabsContent value="import" className="flex flex-col gap-4">
          <p>
            Open a local JSONL transcript. Imported records are read-only and disappear on reload.
          </p>
          {picker ? (
            <Button
              disabled={busy}
              onClick={() =>
                perform(async () => {
                  const handle = (await picker.call(window))[0]
                  return store.open(await handle.getFile(), repo, handle)
                })
              }
            >
              <Radio data-icon="inline-start" />
              Follow local file
            </Button>
          ) : (
            <p>Use desktop Chrome or Edge to follow a growing file.</p>
          )}
          <Field>
            <FieldLabel htmlFor="file">
              <FileUp />
              Import snapshot
            </FieldLabel>
            <Input
              type="file"
              id="file"
              aria-label="Import snapshot"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) perform(() => store.open(file, repo))
                e.target.value = ''
              }}
            />
          </Field>
        </TabsContent>
      </Tabs>
      {operation.phase === 'checking-preview' && <p role="status">Checking preview…</p>}
      {operation.phase === 'refreshing' && <p role="status">Refreshing references…</p>}
      {operation.phase === 'uncertain' && (
        <Alert tabIndex={-1} ref={failure} className="grid-cols-1 gap-2">
          <AlertTitle>Launch unconfirmed · {access}</AlertTitle>
          <AlertDescription className="wrap-anywhere">
            Codex may already be working. Retrying uses the same request and starts it only if the
            original was never accepted.
            <code className="block text-xs">{operation.session.requestId}</code>
            {operation.issue && <span className="text-destructive">{operation.issue}</span>}
          </AlertDescription>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => perform(operation.session.retry)}>
              Retry same request
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={close}>
              Close
            </Button>
          </div>
        </Alert>
      )}
      {operation.phase === 'failed' && (
        <Alert tabIndex={-1} ref={failure} variant="destructive" className="grid-cols-1">
          <AlertDescription>
            {operation.message}
            {draft.browser && (
              <Button type="button" size="sm" variant="outline" onClick={refreshPreview}>
                Refresh preview
              </Button>
            )}
            {operation.canRefresh && context.length > 0 && (
              <Button type="button" size="sm" variant="outline" onClick={refresh}>
                Refresh references
              </Button>
            )}
          </AlertDescription>
          {investigation && (
            <CompareInvestigation key={JSON.stringify(investigation)} pin={investigation} />
          )}
        </Alert>
      )}
    </Dialog>
  )
}
