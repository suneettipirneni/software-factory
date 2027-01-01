import { MarkdownEditor } from '../board/TicketMarkdown'
import { toast } from 'sonner'
import { sessionCode } from '../../shared/sessionCode'
import { supportsFactoryFlow } from '../../shared/factoryFlow'
import { FlowSummary } from './Flow'
import { useReducer, useRef, useState } from 'react'
import { useGoalLaunch } from './useGoalLaunch'
import { draftPipeline } from './draftPipeline'
import type { GoalDraft } from '../../shared/goalDrafts'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ShieldCheck, GitCompare, ChevronDown, Workflow } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Field, FieldLabel } from '@/components/ui/field'
import { Choice, Dialog } from '../ui'
import {
  builderRoutingError,
  automaticReview,
  standard,
  freezeTeam,
  turns,
  type Pipeline,
} from '../../shared/pipelines'
import type { Goal, GoalInput } from '../../shared/loops'
import type { Connection, RecordItem } from '../../shared/contracts'
import type { useGoals } from './useGoals'
import {
  initialPicker,
  pickMessage,
  passageTransition,
  type GoalField,
  type PickerEvent,
} from './threadPicker'
import { type ThreadSelection } from './teamBrief'
import { GoalDrafts } from './GoalDrafts'
import { RepairDetails } from './RepairContext'
import { ThreadContext } from './ThreadContext'
import { useProjectWork, ProjectError } from '../production/ProjectWork'
import { Intake, type Signal, type ComparisonSettings } from '../production/Forms'
import { Interview, complete } from '../production/Interview'
import { verification } from '../../shared/production/contracts'
import {
  initialDelivery,
  deliveryPanel,
  comparisonSource,
  teamComparisonBrief,
  projectCheck,
  comparisonReceipt,
  comparisonClaim,
  type DeliveryPanel,
} from './comparison'
import './builderReview.css'
import './comparison.css'

type Props = {
  connection: Connection
  teams: Pipeline[]
  initialTeam?: string
  agents: RecordItem[]
  control: ReturnType<typeof useGoals>
  fromSession?: number
  fromJob?: string
  seed?: Pick<GoalInput, 'title' | 'instructions' | 'checks' | 'source' | 'visualReview'>
  quick?: boolean
  thread?: ThreadSelection
  draft?: GoalDraft
  launchEnabled?: boolean
  close: () => void
  cancel?: () => void
  started: (goal: Goal) => void
  signal?: Signal
  onTicket?: (id: string, running: boolean) => void
}

export function GoalComposer({
  connection,
  teams,
  initialTeam,
  agents,
  control,
  seed,
  fromSession,
  fromJob,
  draft,
  launchEnabled = true,
  thread,
  quick,
  close,
  cancel = close,
  started,
  signal,
  onTicket,
}: Props) {
  const label = draft?.input.sessionLabel
  const session = draft
    ? draft.input.repo === connection.project && label?.repo === connection.project
      ? label.id
      : undefined
    : fromSession
  const { launch, busy, run, conflict } = useGoalLaunch({
    draft,
    control,
    project: connection.project,
    close,
    started,
  })
  const project = useProjectWork()
  const { desk } = project
  const skills = desk.project === connection.project ? desk.data?.skills : undefined
  const configured = !!skills && complete(skills)
  const initial = draft?.input ?? seed
  const [{ mode, optionsOpen }, panel] = useReducer(
    deliveryPanel,
    undefined,
    (): DeliveryPanel => ({
      optionsOpen: false,
      mode: quick
        ? 'compare'
        : initialDelivery({
            ready: configured,
            audit: !!signal?.audit,
            seeded: !!(draft || seed || thread || initialTeam || fromSession !== undefined),
          }),
    }),
  )
  const [formatting, format] = useState(false)
  const comparing = mode === 'compare'
  const [blocker, setBlocker] = useState<string | undefined>('Checking available models…')
  const savingComparison = comparing && desk.phase === 'writing'
  const brief = useRef<HTMLFormElement>(null)
  const saving = useRef(false)
  const [saveError, setSaveError] = useState<string>()
  const [title, setTitle] = useState(initial?.title ?? signal?.title ?? '')
  const [picker, setPicker] = useState(() => (thread ? initialPicker(thread) : undefined))
  const [selectionWarning, warnSelection] = useState(false)
  const [{ fields, receipt }, changeFields] = useReducer(passageTransition, {
    receipt: { phase: 'idle' },
    fields: {
      instructions: initial?.instructions ?? signal?.claim ?? '',
      checks:
        initial?.checks.join('\n') ?? (signal?.audit ? 'Five different mutation cases pass.' : ''),
    },
  })
  function pick(event: PickerEvent) {
    changeFields({ type: 'selection' })
    warnSelection(false)
    setPicker((current) => (thread && current ? pickMessage(thread, current, event) : current))
  }
  function copy(field: GoalField, id: string) {
    const message = picker?.source.messages.find((m) => m.id === id)
    if (!message || picker?.editor.phase !== 'idle' || frozen) return
    changeFields({ type: 'append', id, field, body: message.body })
  }
  const pipelinePicker = useRef<HTMLButtonElement>(null)
  const [detached, detach] = useState(false)
  const source = detached ? undefined : thread ? picker?.source : initial?.source
  const [teamId, chooseTeam] = useState<string>()
  const original = draft?.input
  const options = [
    standard,
    ...(original?.repair ? [] : [automaticReview]),
    ...teams.filter((t) => t.id !== automaticReview.id),
  ]
  const saved = original && !teamId ? draftPipeline(original, teams, agents) : undefined
  const team = options.find(
    (t) =>
      t.id ===
      (teamId ??
        original?.pipeline?.id ??
        initialTeam ??
        (original ? standard.id : automaticReview.id)),
  )
  const pipeline = team ? freezeTeam(team, agents) : original?.pipeline
  const check =
    saved ??
    draftPipeline(
      {
        repo: connection.project,
        pipeline,
      },
      teams,
      agents,
    )
  const routing = team && builderRoutingError(team, agents, connection.project)
  const needsChoice = !!routing || check.phase !== 'current'
  const hasBuilder =
    !needsChoice && pipeline?.steps.some((step) => step.role === 'Builder') === true
  const [visualReview, requireVisual] = useState<boolean>(!!initial?.visualReview)
  const [write, allow] = useState(original?.write ?? false)
  const [reviewChoice, setReviewChoice] = useState<boolean | undefined>(original?.reviewBuilders)
  const gated = !!original?.repair && write
  const automatic = team?.id === automaticReview.id
  const reviewBuilders = hasBuilder && !automatic && (gated || (reviewChoice ?? write))
  const planned = reviewBuilders && supportsFactoryFlow(pipeline)
  // A saved choice follows the draft across pipeline switches. Unconfigured teams
  // run until the work is verified, the team stalls, or the operator stops it.
  const [chosenLimit, limit] = useState<string | undefined>(
    original ? String(original.budget ?? 'No maximum') : undefined,
  )
  const budget = chosenLimit ?? String(pipeline?.cycles ?? 'No maximum')
  const current = control.goals.find((g) => g.status === 'running')
  const uncertain = launch.phase === 'uncertain'
  const frozen = busy || uncertain || savingComparison
  const canStart =
    !conflict &&
    !busy &&
    !control.busy &&
    (uncertain || (!needsChoice && !current && launchEnabled))
  function selectPipeline(id: string) {
    chooseTeam(id)
    allow(false)
    setReviewChoice(undefined)
  }
  const claim = comparisonClaim(fields.instructions, fields.checks, source)
  const length = comparisonClaim(fields.instructions, fields.checks).length
  const lengthError =
    length > 2000
      ? `Shorten the result or criteria by ${length - 2000} characters. Team excerpts count separately.`
      : undefined
  const missing = !title.trim()
    ? 'Add a goal title'
    : !fields.instructions.trim()
      ? 'Describe the desired result'
      : !fields.checks.trim()
        ? 'Add success criteria'
        : blocker
  const canSaveComparison = !frozen && !missing && !lengthError
  async function saveComparison(settings: ComparisonSettings, intent: 'save' | 'compare') {
    const form = brief.current
    if (!form || !comparing || saving.current || frozen || !configured || lengthError) return
    if (intent === 'compare' && !launchEnabled) return
    if (picker?.editor.phase === 'selecting') {
      warnSelection(true)
      return
    }
    if (!form.reportValidity()) return
    if (!title || !fields.instructions.trim() || !fields.checks.trim()) {
      setSaveError('Enter a goal title, desired result and success criteria.')
      return
    }
    saving.current = true
    setSaveError(undefined)
    try {
      const action = {
        type: 'intake' as const,
        title,
        claim,
        ...settings,
        ...(intent === 'compare' ? { start: 'compare' as const } : {}),
        origin: source
          ? { kind: 'team' as const, thread: source }
          : fromJob && fromSession !== undefined
            ? { kind: 'session' as const, session: fromSession, job: fromJob }
            : undefined,
        ...(signal?.audit ? { audit: true as const } : {}),
      }
      const result = await project.run(action)
      if (!result || brief.current !== form) return
      const id = comparisonReceipt(result.tickets, claim, action)
      if (!id) {
        setSaveError('The comparison could not be confirmed. Refresh Goals before saving again.')
        return
      }
      close()
      const duplicate = desk.data?.tickets.some((t) => t.id === id)
      if (duplicate) toast.info('Linked to the existing comparison. No new jobs started.')
      const open = onTicket ?? project.openTicket
      open(id, !duplicate && intent === 'compare')
    } finally {
      saving.current = false
    }
  }
  function submit(data: FormData, intent: 'start' | 'save') {
    if (comparing) return
    if (intent === 'start' ? !canStart : frozen || needsChoice) return
    if (picker?.editor.phase === 'selecting') {
      warnSelection(true)
      return
    }
    void run(intent, {
      ...(intent === 'save' && session !== undefined
        ? { sessionLabel: { repo: connection.project, id: session } }
        : {}),
      repo: connection.project,
      title: String(data.get('title') ?? ''),
      instructions: fields.instructions,
      checks: String(data.get('checks') ?? '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      pipeline,
      budget: budget === 'No maximum' ? null : Number(budget),
      write: hasBuilder && write,
      reviewBuilders,
      visualReview: visualReview ? true : undefined,
      factoryFlow: automatic ? 'automatic-v1' : planned ? 'intent-v1' : undefined,
      repair: original?.repair,
      source,
    })
  }
  const notice =
    selectionWarning && picker?.editor.phase === 'selecting'
      ? 'Finish selecting your Team excerpt before continuing. The thread limit is 8,000 characters.'
      : conflict
        ? 'This draft started in another window. Copy any unsaved changes before closing.'
        : launch.phase === 'failed'
          ? launch.message
          : needsChoice && !uncertain
            ? routing || 'Choose a current team before saving or starting.'
            : uncertain
              ? 'Start unconfirmed. Retry sends the same request. If you close, check Goals and Drafts before starting again.'
              : !launchEnabled
                ? 'Codex is unavailable. You can still save a draft.'
                : current
                  ? 'A goal is running. Save a draft or pause it before starting another.'
                  : undefined
  return (
    <Dialog
      wide
      initialFocus="goal-title"
      description={
        session !== undefined
          ? 'From ' + sessionCode(session) + ' · Edit the original brief and checks.'
          : undefined
      }
      title={draft ? 'Edit goal draft' : 'New delivery goal'}
      close={() => !busy && !savingComparison && cancel()}
    >
      <div className="goal-composer flex min-h-0 min-w-0 flex-col gap-3">
        <fieldset
          className="min-h-0 min-w-0 overflow-y-auto px-1 py-1"
          disabled={frozen}
          inert={frozen}
        >
          {comparing && (
            <p className="goal-compare-hint">
              Two builders and two blind reviewers use a pinned Git commit. Uncommitted edits and
              installed dependencies stay out of the comparison.
            </p>
          )}
          <form ref={brief} id="goal-brief" onSubmit={(e) => e.preventDefault()}>
            <div className="flex min-w-0 flex-col gap-3">
              {original?.repair && <RepairDetails repair={original.repair} />}
              {source && (
                <ThreadContext
                  key={comparing ? 'compare' : 'team'}
                  collapsed={
                    comparing &&
                    source.messages.length === 1 &&
                    source.messages[0].body.trim() === fields.instructions.trim() &&
                    picker?.editor.phase !== 'selecting'
                  }
                  source={source}
                  picker={
                    thread && picker
                      ? {
                          options: thread.options,
                          editor: picker.editor,
                          pick,
                          copy,
                          receipt,
                          undo: () => changeFields({ type: 'undo', receipt }),
                        }
                      : undefined
                  }
                />
              )}
              {initial?.source && !thread && (
                <Button
                  variant="link"
                  size="sm"
                  className="self-start"
                  type="button"
                  onClick={() => detach(!detached)}
                >
                  {detached ? 'Restore Team context' : 'Remove Team context'}
                </Button>
              )}
              <div className="goal-writing">
                <Field className="gap-1">
                  <FieldLabel htmlFor="goal-title">Goal title</FieldLabel>
                  <Input
                    id="goal-title"
                    required
                    name="title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="What should change?"
                    maxLength={120}
                  />
                </Field>
                <Field className="gap-1">
                  <div className="flex items-center justify-between gap-1">
                    <FieldLabel htmlFor="goal-target">Desired result</FieldLabel>{' '}
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      aria-expanded={formatting}
                      onClick={() => format(!formatting)}
                    >
                      Formatting
                    </Button>
                  </div>
                  <MarkdownEditor
                    toolsVisible={formatting}
                    id="goal-target"
                    label="Desired result"
                    value={fields.instructions}
                    change={(value) => changeFields({ type: 'edit', field: 'instructions', value })}
                    placeholder="Describe the outcome and any constraints…"
                    limit={16000}
                  />
                </Field>
                <Field className="gap-1">
                  <FieldLabel htmlFor="goal-criteria">Success criteria</FieldLabel>
                  <Textarea
                    id="goal-criteria"
                    required
                    name="checks"
                    value={fields.checks}
                    onChange={(e) =>
                      changeFields({ type: 'edit', field: 'checks', value: e.target.value })
                    }
                    placeholder="One check per line"
                    maxLength={5000}
                  />
                </Field>
              </div>
              <div className="goal-tools">
                {!signal?.audit && (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className={comparing ? undefined : 'min-w-0 w-full justify-start'}
                      aria-expanded={comparing ? undefined : optionsOpen}
                      aria-controls={comparing ? undefined : 'delivery-options'}
                      onClick={() => {
                        panel(comparing ? 'return' : 'toggle')
                      }}
                    >
                      {comparing ? (
                        <>
                          <Workflow />
                          Team workflow
                        </>
                      ) : (
                        <>
                          <ChevronDown />
                          Delivery options
                          <span
                            aria-hidden="true"
                            className="ml-auto truncate font-normal text-muted-foreground"
                          >
                            {pipeline?.name}
                          </span>
                        </>
                      )}
                    </Button>
                    {!draft && (optionsOpen || comparing) && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={frozen}
                        aria-pressed={comparing}
                        onClick={() => {
                          if (!comparing) {
                            if (
                              mode === 'pipeline' &&
                              thread &&
                              source &&
                              !title &&
                              !fields.instructions &&
                              !fields.checks
                            ) {
                              const brief = teamComparisonBrief(source)
                              if (brief) {
                                setTitle(brief.title)
                                changeFields({
                                  type: 'edit',
                                  field: 'instructions',
                                  value: brief.instructions,
                                })
                                changeFields({ type: 'edit', field: 'checks', value: brief.checks })
                              }
                            }
                            allow(false)
                            setReviewChoice(undefined)
                            panel('compare')
                          }
                        }}
                      >
                        <GitCompare />
                        Compare builds
                      </Button>
                    )}
                  </>
                )}
              </div>
              {!comparing && (
                <div id="delivery-options" className="flex flex-col gap-3" hidden={!optionsOpen}>
                  <div className="flex flex-wrap gap-3">
                    <Field className="min-w-0 flex-[2_1_175px] gap-1">
                      <div className="flex flex-wrap items-center justify-between gap-x-2">
                        <FieldLabel>Team pipeline</FieldLabel>
                        {!original?.repair &&
                          !needsChoice &&
                          (automatic || team?.id === standard.id) && (
                            <Button
                              type="button"
                              size="xs"
                              variant="link"
                              className="h-auto px-0"
                              title="Switching resets workspace edits to read only."
                              onClick={() =>
                                selectPipeline(automatic ? standard.id : automaticReview.id)
                              }
                            >
                              <ShieldCheck />{' '}
                              {automatic ? 'Use standard delivery' : 'Use automatic review'}
                            </Button>
                          )}
                      </div>
                      <Select value={needsChoice ? '' : team?.id} onValueChange={selectPipeline}>
                        <SelectTrigger
                          ref={pipelinePicker}
                          aria-label="Team pipeline"
                          className="w-full"
                        >
                          <SelectValue placeholder="Select a team" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {options.map((t) => (
                              <SelectItem key={t.id} value={t.id}>
                                {t.name}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field className="min-w-0 flex-[1_1_120px] gap-1">
                      <FieldLabel>
                        {pipeline?.flow?.kind === 'climb' ? 'Maximum trials' : 'Maximum cycles'}
                      </FieldLabel>
                      <Choice
                        label={
                          pipeline?.flow?.kind === 'climb' ? 'Maximum trials' : 'Maximum cycles'
                        }
                        value={budget}
                        options={['1', '2', '3', '4', '5', 'No maximum']}
                        onChange={limit}
                      />
                    </Field>
                  </div>
                  {needsChoice && (
                    <Alert>
                      <AlertDescription>
                        {original?.repair && !original.pipeline
                          ? 'Choose a team in this checkout. Enable Builder edits to implement the fix.'
                          : check.phase === 'changed'
                            ? 'The saved pipeline or an agent has changed.'
                            : 'The team or one of its agents is unavailable.'}{' '}
                        Permissions reset to read only when selecting a team.
                      </AlertDescription>
                    </Alert>
                  )}
                  <p className="wrap-anywhere">
                    {needsChoice && original?.pipeline
                      ? 'Saved team · ' + original.pipeline.name + ' · '
                      : ''}
                    {(needsChoice ? original?.pipeline : pipeline)?.steps
                      .map((s) =>
                        s.stage
                          ? s.stage + ' (' + s.name + ')'
                          : s.name === s.role
                            ? s.role
                            : s.name + ' (' + s.role + ')',
                      )
                      .join(' → ')}
                  </p>
                  {!needsChoice && pipeline?.flow && <FlowSummary flow={pipeline.flow} />}
                  {hasBuilder && (
                    <div className="builder-settings">
                      <label>
                        Allow Builder to edit this workspace
                        <Switch
                          checked={write}
                          onCheckedChange={(next) => {
                            allow(next)
                            setReviewChoice(undefined)
                          }}
                        />
                      </label>
                      {automatic ? (
                        <p>
                          The team handles planning, fixes and retries. Three Testers check
                          behavior, boundaries and regressions. A Reviewer reruns checks
                          {visualReview
                            ? ' before your visual review'
                            : ' and approves locally on success'}
                          . Failures return to the Builder
                          {budget === 'No maximum' ? '' : ' within your cycle limit'}. No merge or
                          push.
                        </p>
                      ) : (
                        <>
                          <label>
                            Review Builder handoffs
                            <Switch
                              checked={reviewBuilders}
                              disabled={gated}
                              onCheckedChange={setReviewChoice}
                              aria-describedby="builder-review-help"
                            />
                          </label>
                          <p id="builder-review-help">
                            {gated
                              ? 'Each Builder turn requires your approval. Check the target branch and prompt before approving.'
                              : reviewBuilders
                                ? 'Pause before every Builder turn, including retries. Review the exact prompt, request changes or end the goal.'
                                : 'Builders start automatically, including on retries.'}{' '}
                            {write && 'Only Builders can edit files.'}
                            {planned &&
                              ' The Lead proposes a plan first. Tester and Reviewer must each run a check.'}
                          </p>
                        </>
                      )}
                      <label>
                        Review visual proof
                        <Switch
                          checked={visualReview}
                          onCheckedChange={requireVisual}
                          disabled={frozen}
                        />
                      </label>
                      {visualReview && (
                        <p>
                          Check the Builder’s recording before approval. If capture is unavailable,
                          document how you verified the result. Read-only runs cannot create
                          recordings.
                        </p>
                      )}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground wrap-anywhere">
                    Work continues while the local service runs. Later roles receive summaries and
                    selected output from earlier turns.
                  </p>
                </div>
              )}
            </div>
          </form>
          {mode !== 'pipeline' && (
            <div className="comparison-fields" hidden={!comparing}>
              {skills ? (
                configured ? (
                  <Intake
                    skills={skills}
                    source={signal?.source ?? comparisonSource(source, fromSession)}
                    audit={signal?.audit}
                    verify={
                      initial?.checks.find((line) => verification.safeParse(line).success) ??
                      projectCheck(skills)
                    }
                    save={saveComparison}
                    onBlocker={setBlocker}
                  />
                ) : (
                  <Interview key={JSON.stringify(skills)} skills={skills} run={project.run} />
                )
              ) : (
                !desk.error && <p role="status">Loading project settings…</p>
              )}
            </div>
          )}
        </fieldset>
        {comparing && <ProjectError />}
        {comparing &&
          (lengthError ||
            saveError ||
            (selectionWarning && picker?.editor.phase === 'selecting')) && (
            <p role="alert" className="goal-compare-error">
              {lengthError ?? saveError ?? 'Finish selecting your Team excerpt before continuing.'}
            </p>
          )}
        {!comparing && notice && (
          <Alert
            variant={
              selectionWarning || conflict || launch.phase === 'failed' ? 'destructive' : 'default'
            }
          >
            <AlertDescription className="max-h-28 overflow-auto wrap-anywhere">
              <div className="flex flex-wrap items-center gap-2">
                <span>{notice}</span>
                {needsChoice && !uncertain && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      panel('choosePipeline')
                      requestAnimationFrame(() => pipelinePicker.current?.click())
                    }}
                  >
                    Select pipeline
                  </Button>
                )}
                {launch.phase === 'failed' && launch.message.includes('30 drafts') && (
                  <GoalDrafts project={connection.project} />
                )}
              </div>
            </AlertDescription>
          </Alert>
        )}
        {comparing ? (
          configured && (
            <footer className="goal-compare-actions">
              <div>
                <strong role="status">
                  {missing ||
                    (!launchEnabled
                      ? 'Codex unavailable. Save for later.'
                      : 'Isolated edits and tests · Stop anytime')}
                </strong>
                <p>
                  {missing
                    ? 'Finish setup to save or run this comparison.'
                    : 'A passing prototype starts the build. Nothing merges.'}
                </p>
              </div>
              <span className="flex flex-wrap gap-2">
                <Button
                  form="compare-goal"
                  type="submit"
                  variant="outline"
                  disabled={!canSaveComparison}
                  title="Save without starting jobs"
                >
                  {savingComparison ? 'Saving…' : 'Save comparison'}
                </Button>
                <Button
                  form="compare-goal"
                  type="submit"
                  name="compare"
                  disabled={!canSaveComparison || !launchEnabled}
                >
                  Run comparison
                </Button>
              </span>
            </footer>
          )
        ) : (
          <footer className="flex min-w-0 flex-wrap items-center gap-3 border-t pt-3">
            <div className="grid min-w-0 flex-[1_1_210px] gap-1 text-xs">
              <span className="flex items-center gap-2">
                <ShieldCheck aria-hidden className="size-4 shrink-0" />
                {hasBuilder && write
                  ? reviewBuilders
                    ? 'Review before edits'
                    : 'Automatic edits'
                  : 'Read only'}{' '}
                ·{' '}
                {budget === 'No maximum' ? (
                  'No maximum · Uses quota until stopped or finished'
                ) : (
                  <>
                    Up to {turns(Number(budget), pipeline)} turns
                    {automatic && ' + evidence retries'}
                  </>
                )}
              </span>
              <span
                className="truncate text-left pl-6 text-muted-foreground"
                dir="rtl"
                title={connection.cwd}
                aria-label={connection.cwd}
              >
                <bdi dir="ltr">
                  {connection.cwd}
                  {visualReview ? ' · Visual review' : ''}
                </bdi>
              </span>
            </div>
            <div className="ml-auto flex flex-wrap gap-2">
              {!uncertain && (
                <Button
                  type="button"
                  variant={canStart ? 'outline' : 'default'}
                  form="goal-brief"
                  disabled={conflict || frozen || needsChoice}
                  onClick={(e) => submit(new FormData(e.currentTarget.form!), 'save')}
                >
                  {launch.phase === 'saving' && launch.intent === 'save' ? 'Saving…' : 'Save draft'}
                </Button>
              )}
              <Button
                type="button"
                form="goal-brief"
                variant={canStart ? 'default' : 'outline'}
                disabled={!canStart}
                onClick={(e) => {
                  const form = e.currentTarget.form!
                  if (uncertain || form.reportValidity()) submit(new FormData(form), 'start')
                }}
              >
                {launch.phase === 'uncertain'
                  ? 'Retry start'
                  : launch.phase === 'submitting' ||
                      (launch.phase === 'saving' && launch.intent === 'start')
                    ? 'Starting…'
                    : 'Start goal'}
              </Button>
            </div>
          </footer>
        )}
      </div>
    </Dialog>
  )
}
