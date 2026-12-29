import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { FieldGroup, Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Choice } from '../ui'
import type { Goal } from '../../shared/loops'
import { type Flow } from '../../shared/pipelines'

export function FlowDisclosure({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <Collapsible className="flow-disclosure">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="group h-auto w-full min-w-0 justify-start py-2 text-left whitespace-normal"
        >
          <ChevronRight className="shrink-0 group-aria-expanded:rotate-90 motion-safe:transition-transform" />
          <span className="min-w-0 wrap-anywhere">{title}</span>
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="overflow-hidden">
        <div className="grid min-w-0 gap-2 px-3 pb-2 wrap-anywhere">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  )
}

export const stageHelp = {
  Red: 'Write the regression and show one failing suite.',
  Green: 'Make the smallest fix and pass the same suite.',
  Refactor: 'Clean up the implementation and rerun the suite.',
  Baseline: 'Record the benchmark and a separate passing suite.',
  Candidate: 'Try one change against the best verified result.',
  Measure: 'Repeat both commands independently.',
  Tester: 'Check the acceptance criteria independently.',
  Reviewer: 'Inspect evidence and issue a final verdict.',
  Builder: 'Implement the requested change within workspace permissions.',
  Lead: 'Plan the work and identify the highest risk.',
}

export function FlowSettings({ flow, change }: { flow: Flow; change: (flow: Flow) => void }) {
  if (flow.kind === 'tdd')
    return (
      <FieldGroup className="flow-settings">
        <Field>
          <FieldLabel htmlFor="test-name">Required test name fragment</FieldLabel>
          <Input
            id="test-name"
            maxLength={120}
            placeholder="Any named regression"
            value={flow.testName ?? ''}
            onChange={(e) => change({ ...flow, testName: e.target.value })}
          />
        </Field>
        <label className="flex items-center justify-between gap-2">
          Independent rerun{' '}
          <Switch checked={!!flow.rerun} onCheckedChange={(rerun) => change({ ...flow, rerun })} />
        </label>
        <p className="flow-hint">
          Require each Tester to pass the exact Red case and command in addition to independent
          checks.
        </p>
        <div className="tdd-rules">
          {(['Red', 'Green', 'Refactor'] as const).map((name) => (
            <p key={name}>
              <strong>{name}</strong>
              {stageHelp[name]}
            </p>
          ))}
        </div>
        <p className="flow-hint">
          Red runs once. Use named test results with an assertion failure. A revision starts at
          Green.
        </p>
      </FieldGroup>
    )
  return (
    <FieldGroup className="flow-settings">
      <Field>
        <FieldLabel htmlFor="flow-objective">Objective</FieldLabel>
        <Input
          id="flow-objective"
          value={flow.objective}
          maxLength={160}
          required
          onChange={(e) => change({ ...flow, objective: e.target.value })}
        />
      </Field>
      <div className="metric-fields">
        <Field>
          <FieldLabel htmlFor="flow-key">Metric key</FieldLabel>
          <Input
            id="flow-key"
            required
            maxLength={40}
            value={flow.metric}
            onChange={(e) => change({ ...flow, metric: e.target.value })}
          />
        </Field>
        <Field>
          <FieldLabel>Better result</FieldLabel>
          <Choice
            label="Better result"
            options={['Lower', 'Higher']}
            value={flow.direction === 'higher' ? 'Higher' : 'Lower'}
            onChange={(value) =>
              change({ ...flow, direction: value === 'Higher' ? 'higher' : 'lower' })
            }
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="flow-delta">Min. gain</FieldLabel>
          <Input
            id="flow-delta"
            type="number"
            min={0}
            step="any"
            required
            value={Number.isNaN(flow.threshold) ? '' : flow.threshold}
            onChange={(e) => change({ ...flow, threshold: e.target.valueAsNumber })}
          />
        </Field>
        <Field>
          <FieldLabel>Stop after</FieldLabel>
          <Choice
            label="Stop after"
            options={['1 miss', '2 misses', '3 misses', '4 misses', '5 misses']}
            value={flow.plateau + (flow.plateau === 1 ? ' miss' : ' misses')}
            onChange={(value) => change({ ...flow, plateau: parseInt(value) })}
          />
        </Field>
        <Field>
          <FieldLabel>Gain units</FieldLabel>
          <Choice
            label="Gain units"
            value={flow.relative ? 'Percent' : 'Metric units'}
            options={['Metric units', 'Percent']}
            onChange={(v) => change({ ...flow, relative: v === 'Percent' })}
          />
        </Field>
        <Field>
          <FieldLabel>Samples per trial</FieldLabel>
          <Choice
            label="Samples per trial"
            value={String(flow.samples ?? 1)}
            options={['1', '3', '5']}
            onChange={(v) => change({ ...flow, samples: v === '5' ? 5 : v === '3' ? 3 : 1 })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="target">Target</FieldLabel>
          <Input
            id="target"
            type="number"
            step="any"
            placeholder="Optional"
            value={flow.target ?? ''}
            onChange={(e) =>
              change({
                ...flow,
                target: e.target.value === '' ? undefined : e.target.valueAsNumber,
              })
            }
          />
        </Field>
      </div>
      <p className="flow-hint">
        The benchmark must emit <code>FACTORY_METRIC {flow.metric || 'key'} &lt;number&gt;</code> on{' '}
        {flow.samples ?? 1} separate {(flow.samples ?? 1) === 1 ? 'line' : 'lines'}. Compare
        medians. Ties count as misses. A verified gain reaching the target stops the run.
      </p>
    </FieldGroup>
  )
}
export function FlowSummary({ flow }: { flow: Flow }) {
  return (
    <p className="flow-hint">
      {flow.kind === 'tdd' ? (
        'Red runs once. Each revision repeats Green, Refactor, testing and review.' +
        (flow.testName ? ' Required name contains ' + flow.testName + '.' : '') +
        (flow.rerun ? ' Independent rerun required.' : '')
      ) : (
        <>
          {flow.objective} · {flow.metric} · {flow.direction} is better · minimum gain{' '}
          {flow.threshold}
          {flow.relative ? '%' : ''} · {flow.samples ?? 1}{' '}
          {flow.samples && flow.samples > 1 ? 'samples' : 'sample'}
          {flow.target !== undefined ? ' · target ' + flow.target : ''} · stop after {flow.plateau}{' '}
          consecutive {flow.plateau === 1 ? 'miss' : 'misses'}. Best measurements are saved. Files
          are never restored automatically.
        </>
      )}
    </p>
  )
}
function TrialHistory({ goal }: { goal: Goal }) {
  const samples = goal.steps.flatMap((s) => (s.gate?.state === 'measured' ? [s.gate.sample] : []))
  if (!samples.length) return null
  const values = samples.map((s) => s.value)
  const min = Math.min(...values)
  const max = Math.max(...values)
  return (
    <div className="trial-history">
      {samples.map((sample) => {
        const verdict = goal.steps.findLast((s) => s.cycle === sample.cycle && s.trial)?.trial
        const best = sample.job === goal.best?.job
        const offset = max === min ? 50 : 100 * ((sample.value / 2 - min / 2) / (max / 2 - min / 2))
        return (
          <div key={sample.job} data-best={best}>
            <span>{sample.cycle ? 'Trial ' + sample.cycle : 'Baseline'}</span>
            <span className="trial-track" aria-hidden>
              <i style={{ left: offset + '%' }} />
            </span>
            <strong>{sample.value}</strong>
            <span>
              {best ? 'Best' : sample.cycle ? (verdict?.state ?? 'Unreviewed') : 'Reference'}
            </span>
          </div>
        )
      })}
    </div>
  )
}
export function FlowProgress({ goal }: { goal: Goal }) {
  const plan = goal.pipeline
  if (!plan?.flow) return null
  const climb = plan.flow.kind === 'climb'
  const best = goal.best
  return (
    <section aria-label="Flow evidence" className="flow-evidence">
      <strong>
        {climb ? 'Trial ' + goal.cycle + ' of ' + goal.budget : 'Test-driven development'}
        {best &&
          ' · Best ' + best.value + ' (' + (best.cycle ? 'trial ' + best.cycle : 'baseline') + ')'}
      </strong>
      <FlowSummary flow={plan.flow} />
      {climb && <TrialHistory goal={goal} />}
      {goal.steps.map((step) => {
        const gate = step.gate
        const stage =
          plan.steps[step.slot ?? 0]?.label || plan.steps[step.slot ?? 0]?.stage || step.role
        const outcome =
          step.trial?.state ??
          (gate?.state === 'measured'
            ? String(gate.sample.value)
            : gate?.state === 'met'
              ? plan.steps[step.slot ?? 0]?.stage === 'Red'
                ? 'Failure confirmed'
                : 'Passed'
              : gate?.state === 'invalid'
                ? gate.reason
                : (step.verification?.state ?? step.outcome ?? 'In progress'))
        return (
          <FlowDisclosure
            key={step.job}
            title={
              <>
                {step.cycle} · {stage} · {outcome}
              </>
            }
          >
            <p>
              {step.agent ?? step.role} ·{' '}
              {step.trial?.reason ??
                step.verification?.reason ??
                step.summary ??
                'Waiting for evidence'}
            </p>
            {gate?.state === 'measured' && (
              <pre>
                {(gate.sample.samples ?? [gate.sample.value]).join(', ') + '\n'}
                {gate.sample.guard + '\n' + gate.sample.command}
              </pre>
            )}
            {gate?.state === 'met' && <pre>{gate.test + '\n' + gate.command}</pre>}
            {step.evidence?.map((text, i) => (
              <pre key={i}>{text}</pre>
            ))}
          </FlowDisclosure>
        )
      })}
    </section>
  )
}
