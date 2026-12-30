import { cycleSuffix } from '../../shared/cycleLimit.ts'
import { useState } from 'react'
import { FieldGroup, Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Choice } from '../ui'
import type { Goal } from '../../shared/loops'
import { turns, type Flow, type Snapshot } from '../../shared/pipelines'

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
      <p className="flow-hint">
        Red runs once. Green and Refactor must pass the original test command. Each new cycle starts
        at Green.
      </p>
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
      </div>
      <p className="flow-hint">
        The benchmark must print <code>FACTORY_METRIC {flow.metric || 'key'} &lt;number&gt;</code>{' '}
        once. Gain uses metric units. Ties count as misses. Goals sets the trial limit.
      </p>
    </FieldGroup>
  )
}
export function FlowPreview({ plan }: { plan: Snapshot }) {
  const [count, setCount] = useState('2')
  const climb = plan.flow?.kind === 'climb'
  return (
    <div className="flow-preview">
      <Choice
        label="Preview limit"
        value={count}
        onChange={setCount}
        options={['1', '2', '3', '4', '5']}
      />
      <span>
        {climb ? 'trial' : 'cycle'}
        {count === '1' ? '' : 's'} · up to {turns(Number(count), plan)} turns
      </span>
      <span className="ml-auto">Preview only</span>
    </div>
  )
}
export function FlowSummary({ flow }: { flow: Flow }) {
  return (
    <p className="flow-hint">
      {flow.kind === 'tdd' ? (
        'Red runs once. Each revision repeats Green, Refactor, testing and review.'
      ) : (
        <>
          {flow.objective} · {flow.metric} · {flow.direction} is better · minimum gain{' '}
          {flow.threshold} · stop after {flow.plateau} consecutive{' '}
          {flow.plateau === 1 ? 'miss' : 'misses'}. Best measurements are saved. Files are never
          restored automatically.
        </>
      )}
    </p>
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
        {climb ? 'Trial ' + goal.cycle + cycleSuffix(goal.budget) : 'Test-driven development'}
        {best &&
          ' · Best ' + best.value + ' (' + (best.cycle ? 'trial ' + best.cycle : 'baseline') + ')'}
      </strong>
      <FlowSummary flow={plan.flow} />
      {goal.steps.map((step) => {
        const gate = step.gate
        const stage = plan.steps[step.slot ?? 0]?.stage ?? step.role
        const outcome =
          step.trial?.state ??
          (gate?.state === 'measured'
            ? String(gate.sample.value)
            : gate?.state === 'met'
              ? stage === 'Red'
                ? 'Failure confirmed'
                : 'Passed'
              : gate?.state === 'invalid'
                ? gate.reason
                : (step.verification?.state ?? step.outcome ?? 'In progress'))
        return (
          <details key={step.job}>
            <summary>
              {step.cycle} · {stage} · {outcome}
            </summary>
            <p>
              {step.agent ?? step.role} ·{' '}
              {step.trial?.reason ??
                step.verification?.reason ??
                step.summary ??
                'Waiting for evidence'}
            </p>
            {gate?.state === 'measured' && (
              <pre>{gate.sample.guard + '\n' + gate.sample.command}</pre>
            )}
            {gate?.state === 'met' && <pre>{gate.command}</pre>}
            {step.evidence?.map((text, i) => (
              <pre key={i}>{text}</pre>
            ))}
          </details>
        )
      })}
    </section>
  )
}
