const format = `Keep the report under 2500 characters. Use exactly these five Markdown headings in order, with plain text beneath each. No preamble, code fences or additional headings.
## Intent
Restate the user's problem and the observable outcome they want in your own words.
## Baseline
Identify the affected code path, current behavior and evidence. Say what could not be verified.
## Work split
Use 1–6 single-line dash bullets (- ). Order the staged handoffs and name each owner, task and dependencies.
## Proof
Give an executable check and expected result. For UI changes include the real app path and actions to verify.
## Risk
Name the key invariant, a case that could break it and a guard against recurrence.`

export const intentInstructions =
  'Stay read-only. Propose a plan for operator review before Builder approval. ' + format
export const automaticIntent =
  'Stay read-only. Hand the plan directly to the Builder. The harness runs each role automatically within the granted permissions. No manual Builder approval is scheduled. ' +
  format

const headings = ['Intent', 'Baseline', 'Work split', 'Proof', 'Risk'] as const
type Section = (typeof headings)[number]
type Report =
  | { phase: 'legacy' }
  | { phase: 'incomplete'; missing: string[] }
  | {
      phase: 'ready'
      intent: string
      baseline: string
      tasks: string[]
      proof: string
      risk: string
    }

// A ready report is display text only. It never grants approval or dispatches work.
// The length target is for the Lead. Preserve longer reports in full.
export function parseIntent(text: string | undefined): Report {
  if (!text || !/^[ \t]*#+[ \t]*(?:Intent|Baseline|Work split|Proof|Risk)\b/im.test(text))
    return { phase: 'legacy' }

  const sections = new Map<Section, string[]>()
  const invalid = new Set<Section>()
  let current: Section | undefined
  for (const line of text.split(/\r\n?|\n/)) {
    if (!line.trim()) {
      if (current && current !== 'Work split') sections.get(current)?.push('')
      continue
    }
    const heading = headings.find((name) => line === '## ' + name)
    if (heading) {
      if (sections.has(heading)) invalid.add(heading)
      if (current && headings.indexOf(heading) < headings.indexOf(current)) {
        invalid.add(current)
        invalid.add(heading)
      }
      current = heading
      sections.set(heading, [])
    } else if (!current || /^\s*(?:##|#(?:\s|$)|```|~~~)/.test(line)) {
      invalid.add(current ?? 'Intent')
    } else {
      sections.get(current)?.push(line)
    }
  }

  const bullets = sections.get('Work split') ?? []
  if (bullets.length > 6 || bullets.some((line) => !/^- +\S/.test(line))) invalid.add('Work split')
  const missing = headings.filter(
    (name) => !sections.get(name)?.some((line) => line.trim()) || invalid.has(name),
  )
  if (missing.length) return { phase: 'incomplete', missing }

  const body = (name: Section) => sections.get(name)!.join('\n').trim()
  return {
    phase: 'ready',
    intent: body('Intent'),
    baseline: body('Baseline'),
    tasks: bullets.map((line) => line.slice(2).trim()),
    proof: body('Proof'),
    risk: body('Risk'),
  }
}

// Keep the cited output literal in the plan, including Markdown punctuation.
export function observation(baseline: string) {
  const lines = baseline.split('\n')
  const matches = lines.filter((line) => /^Observed:/i.test(line.trim()))
  if (matches.length !== 1) return
  const excerpt = matches[0].trim().slice('Observed:'.length).trim()
  if (
    excerpt.length < 6 ||
    excerpt.length > 160 ||
    /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(excerpt)
  )
    return
  return {
    excerpt,
    description: lines
      .filter((line) => line !== matches[0])
      .join('\n')
      .trim(),
  }
}
