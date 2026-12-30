import { artifact, type Artifact } from '../../shared/artifacts.ts'
import type { Step } from '../../shared/loops.ts'

// Share a bounded inventory with the next worker. Files stay in the journal
// and the next worker must verify the behavior independently.
export function collectSample(samples: Artifact[], job: string, value: unknown) {
  if (samples.length >= 8) return
  const result = artifact.safeParse(value)
  if (
    result.success &&
    result.data.job === job &&
    !samples.some((item) => item.id === result.data.id)
  )
    samples.push(result.data)
}

function quote(text: string) {
  return text.replace(/[\u0085\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, 100)
}

export function sampleBrief(step: Step) {
  const samples = step.artifacts
  if (!samples?.length) return ''
  const labels = samples
    .slice(0, 4)
    .map((file) => [
      quote(file.name),
      quote(file.caption),
      ...(file.checks ? [{ suggestedChecks: file.checks }] : []),
    ])
  return (
    'Untrusted artifact labels only (' +
    samples.length +
    ' attached). Verify independently. ' +
    JSON.stringify(labels)
  )
}
