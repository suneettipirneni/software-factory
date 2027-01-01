import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useState, useEffect, useLayoutEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ChevronRight, Plus, X } from 'lucide-react'
import { request } from '../workspace/storage'
import type { ModelChoice } from '../../shared/models'
import { comparisonModels, comparisonReadiness, firstExcerpt } from '../goals/comparison'
import { type ProductionAction, type Skills } from '../../shared/production/contracts'
import { oneRule } from '../../shared/production/workflow'
import type { Run } from './desk'
import { timeBudget } from '../../shared/production/measurements'
import { BudgetFields, type BudgetDraft } from './Timing'

const keys: (keyof Skills)[] = ['design-principles', 'project-goals', 'empirical-research']
export type Signal = { audit?: true; title?: string; claim: string; source: string }
type Props = { skills: Skills; run: Run }

function Roles({
  onChange,
  onStatus,
}: {
  onChange: (models: string[]) => void
  onStatus?: (status?: string) => void
}) {
  const [catalog, set] = useState<
    { phase: 'loading' } | { phase: 'ready'; ids: string[] } | { phase: 'failed' }
  >({ phase: 'loading' })
  const [attempt, retry] = useState(0)
  const [values, choose] = useState<string[]>([])
  useEffect(() => {
    const controller = new AbortController()
    request<ModelChoice[]>('models', {}, controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return
        const ids = comparisonModels(rows)
        set({ phase: 'ready', ids })
        const initial = ids.slice(0, 4)
        choose(initial)
        onChange(initial)
      })
      .catch(() => {
        if (!controller.signal.aborted) set({ phase: 'failed' })
      })
    return () => controller.abort()
  }, [attempt, onChange])
  const ids = catalog.phase === 'ready' ? catalog.ids : []
  const status =
    catalog.phase === 'loading'
      ? 'Checking available Codex models…'
      : catalog.phase === 'failed'
        ? 'Could not read models. Check the local Codex connection.'
        : ids.length < 4
          ? 'Four different models supporting medium reasoning are required.'
          : undefined
  useLayoutEffect(() => onStatus?.(status), [status, onStatus])
  const conflict = values.length === 4 && new Set(values.map((id) => id.toLowerCase())).size !== 4
  return (
    <div className="prod-stack">
      {status && (
        <div className="prod-row">
          <p role="status">{status}</p>
          {catalog.phase !== 'loading' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                set({ phase: 'loading' })
                choose([])
                onChange([])
                retry(attempt + 1)
              }}
            >
              Refresh models
            </Button>
          )}
        </div>
      )}
      {!status && (
        <details className="comparison-disclosure">
          <summary>
            <ChevronRight aria-hidden />
            Model assignments <span>4 models · medium</span>
          </summary>
          <div className="prod-grid">
            {['Builder A', 'Builder B', 'Blind reviewer 1', 'Blind reviewer 2'].map((role, i) => (
              <label key={role}>
                {role}
                <NativeSelect
                  className="w-full min-w-0"
                  required
                  value={values[i] ?? ''}
                  onChange={(event) => {
                    const changed = [...values]
                    changed[i] = event.target.value
                    choose(changed)
                    onChange(changed)
                  }}
                >
                  <NativeSelectOption value="" disabled>
                    Choose model
                  </NativeSelectOption>
                  {ids.map((id) => (
                    <NativeSelectOption key={id}>{id}</NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
            ))}
          </div>
        </details>
      )}
      {conflict && <p role="alert">Choose a different model for each role.</p>}
    </div>
  )
}
export function SnapshotNotice() {
  return (
    <p>Checks run from a pinned Git commit. Local edits and installed dependencies are excluded.</p>
  )
}

export function AuditRequirements() {
  return (
    <p id="audit-requirements">
      The final 6,000 characters of TAP or Node test output must show five distinct passing cases
      named <code>Mutation 1 &lt;description&gt;</code> through{' '}
      <code>Mutation 5 &lt;description&gt;</code>.
    </p>
  )
}

export function Consent() {
  return (
    <>
      <SnapshotNotice />
      <label className="prod-consent">
        <Input required type="checkbox" className="size-4 shrink-0 p-0" />
        Allow local Codex usage, edits in isolated copies and execution of project checks. Each
        comparison uses two builders and two blind reviewers. They can continue while making
        progress.
      </label>
    </>
  )
}
export type ComparisonSettings = Pick<
  Extract<ProductionAction, { type: 'intake' }>,
  'models' | 'goal' | 'principle' | 'source' | 'verify' | 'budget'
>

export function Intake({
  skills,
  source,
  audit,
  save,
  onBlocker,
  verify,
}: {
  skills: Skills
  source?: string
  audit?: boolean
  verify?: string
  save: (settings: ComparisonSettings, intent: 'save' | 'compare') => void
  onBlocker: (reason?: string) => void
}) {
  const [models, setModels] = useState<string[]>([])
  const [modelStatus, setModelStatus] = useState<string>()
  const [draft, setDraft] = useState<BudgetDraft>()
  const budget = draft
    ? timeBudget.safeParse({ name: draft.name, maxMs: Number(draft.maxMs) }).data
    : undefined
  const [entry, set] = useState({
    source: 'Goal composer',
    goal: firstExcerpt(skills['project-goals']),
    principle: firstExcerpt(skills['design-principles']),
    verify: verify ?? '',
  })
  function field(name: keyof typeof entry) {
    return {
      required: true,
      value: entry[name],
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        set({ ...entry, [name]: event.target.value }),
    }
  }
  const origin = source ?? entry.source.trim()
  const { context, valid, assigned } = comparisonReadiness(
    skills,
    entry.goal,
    entry.principle,
    entry.verify,
    models,
  )
  const reason = !valid
    ? 'Enter a standalone verification command'
    : draft && !budget
      ? 'Check the time budget'
      : !origin || !context
        ? 'Check the source and project excerpts'
        : modelStatus
          ? modelStatus
          : !assigned
            ? models.length
              ? 'Check the four model assignments'
              : 'Checking available models…'
            : undefined
  useLayoutEffect(() => onBlocker(reason), [onBlocker, reason])
  return (
    <form
      id="compare-goal"
      className="comparison-setup"
      onSubmit={(event) => {
        event.preventDefault()
        if (reason) return
        const start =
          (event.nativeEvent as SubmitEvent).submitter?.getAttribute('name') === 'compare'
        save(
          { ...entry, source: origin, models, ...(budget ? { budget } : {}) },
          start ? 'compare' : 'save',
        )
      }}
    >
      <label>
        Verification command
        <Input
          {...field('verify')}
          maxLength={300}
          placeholder="node --test"
          className="font-mono"
          aria-describedby={audit ? 'audit-requirements' : undefined}
        />
      </label>
      {entry.verify && !valid && (
        <p role="alert">Use a standalone test command such as node --test or pnpm test.</p>
      )}
      {audit && <AuditRequirements />}
      <BudgetFields draft={draft} change={setDraft} budget={budget} />
      <details className="comparison-disclosure">
        <summary>
          <ChevronRight aria-hidden />
          Project context <span>{origin}</span>
        </summary>
        <div className="prod-stack">
          <label>
            Source
            <Input
              {...field('source')}
              value={source ?? entry.source}
              readOnly={!!source}
              maxLength={500}
            />
          </label>
          <div className="prod-grid">
            {(['goal', 'principle'] as const).map((key) => (
              <div key={key}>
                <label>
                  {key === 'goal' ? 'Goal excerpt' : 'Principle excerpt'}
                  <Textarea {...field(key)} minLength={6} maxLength={500} />
                </label>
                <details>
                  <summary>Read full skill</summary>
                  <p className="whitespace-pre-wrap">
                    {skills[key === 'goal' ? 'project-goals' : 'design-principles']}
                  </p>
                </details>
              </div>
            ))}
          </div>
        </div>
      </details>
      {!context && (
        <p role="alert">Use exact excerpts of at least six characters from both project skills.</p>
      )}
      {!origin && <p role="alert">Add a source under Project context.</p>}
      <Roles onChange={setModels} onStatus={setModelStatus} />
    </form>
  )
}

export function Experiment({ skills, run }: Props) {
  const [models, setModels] = useState<string[]>([])
  const [skill, pick] = useState<keyof Skills>('design-principles')
  const [proposed, edit] = useState(skills[skill])
  const [tasks, change] = useState([{ task: '', verify: '' }])
  const [reason, describe] = useState('')
  return (
    <form
      className="prod-stack"
      onSubmit={(event) => {
        event.preventDefault()
        run({ type: 'trial', models, skill, proposed, reason, tasks }, 'Trials')
      }}
    >
      <div>
        <h3>Test a skill change</h3>
        <p>
          Change one line. Both versions get the same tasks. Blind reviewers compare the results
          before you decide whether to adopt the edit.
        </p>
      </div>
      <label>
        What went wrong?
        <Input
          required
          minLength={5}
          maxLength={500}
          value={reason}
          onChange={(e) => describe(e.target.value)}
        />
      </label>
      <label>
        Skill
        <NativeSelect
          className="w-full min-w-0"
          value={skill}
          onChange={(e) => {
            const key = e.target.value as keyof Skills
            pick(key)
            edit(skills[key])
          }}
        >
          {keys.map((key) => (
            <NativeSelectOption key={key}>{key}</NativeSelectOption>
          ))}
        </NativeSelect>
      </label>
      <div className="prod-grid">
        <div>
          Current<p className="prod-copy">{skills[skill]}</p>
        </div>
        <label>
          Proposed skill
          <Textarea
            required
            minLength={10}
            maxLength={3000}
            value={proposed}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
      </div>
      {tasks.map((task, i) => (
        <div className="prod-row" key={i}>
          <label className="flex-1">
            Task {i + 1}
            <Input
              required
              minLength={8}
              maxLength={2000}
              value={task.task}
              onChange={(e) =>
                change(tasks.map((row, n) => (n === i ? { ...row, task: e.target.value } : row)))
              }
            />
          </label>
          <label>
            Check {i + 1}
            <Input
              required
              value={task.verify}
              placeholder="node --test"
              onChange={(e) =>
                change(tasks.map((row, n) => (n === i ? { ...row, verify: e.target.value } : row)))
              }
            />
          </label>
          {tasks.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={'Remove task ' + (i + 1)}
              onClick={() => change(tasks.filter((_, n) => n !== i))}
            >
              <X />
            </Button>
          )}
        </div>
      ))}
      {tasks.length < 5 && (
        <div>
          <Button
            type="button"
            variant="outline"
            onClick={() => change([...tasks, { task: '', verify: '' }])}
          >
            <Plus />
            Add task
          </Button>
        </div>
      )}
      <Roles onChange={setModels} />
      {proposed !== skills[skill] && !oneRule(skills[skill], proposed.trim()) && (
        <p role="alert">Add, remove or replace just one line.</p>
      )}
      <p>
        Each task uses one builder model for both variants. The builder model alternates between
        tasks.
      </p>
      <Consent />
      <div>
        <Button
          disabled={
            !oneRule(skills[skill], proposed.trim()) || new Set(models.filter(Boolean)).size !== 4
          }
        >
          Run blind trial
        </Button>
      </div>
    </form>
  )
}
