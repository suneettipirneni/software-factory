import { publicText } from './activity.ts'
import type { Candidate } from '../../shared/production/candidates.ts'

// The ballot determines which copies need work. Only quote a short
// defect attached to that copy. Opening paragraphs often describe passes.
export function repairHeadline(
  reason: string,
  affected: readonly ('A' | 'B')[],
  order: readonly Candidate[],
  notes: Partial<Record<'A' | 'B', string>> = {},
) {
  const sentences = reason.split(/(?:\r?\n)+|(?<=[.!?])\s+/u)
  return [...new Set(affected)]
    .map((letter) => {
      const version = order[letter === 'A' ? 0 : 1] + 1
      // Earlier reviewers used short "A: ..." sections. Read the first
      // sentence for the affected copy, never the introductory paragraph.
      const labeled = sentences
        .find((s) => s.trim().startsWith(letter + ':'))
        ?.trim()
        .slice(2)
        .trim()
      const note = notes[letter]?.trim() || labeled
      if (
        note &&
        note.length <= 160 &&
        !/[\r\n\`<>]|\b(?:version|copy|candidate|patch) (?:[AB]|[12])\b/i.test(note) &&
        !/\bB\b|\bA (?:has|is|fails|needs|shows|can)\b/.test(note) &&
        publicText(note)
      ) {
        return {
          version,
          text:
            (note === labeled ? 'version ' + version + ': ' : 'Version ' + version + ' — ') +
            note +
            (/[.!?]$/.test(note) ? '' : '.'),
        }
      }
      const defect = sentences
        .map((s) => s.trim())
        .find(
          (s) =>
            s[0] === letter &&
            /^[AB] (?:needs? (?:a )?(?:repair|fix)|fails?|loses|drops|breaks|overwrites|discards|blocks|crashes|incorrectly|still (?:loses|fails|drops|allows|shows|overwrites))\b/.test(
              s,
            ) &&
            s.length <= 180 &&
            !/\b[AB]\b/.test(s.slice(1)) &&
            !!publicText(s),
        )
      const sentence = defect
        ? defect.slice(1).trimEnd()
        : ' needs a fix. See the full review for details.'
      return {
        version,
        text: 'Version ' + version + sentence + (/[.!?]$/.test(sentence) ? '' : '.'),
      }
    })
    .sort((a, b) => a.version - b.version)
    .map((row) => row.text)
    .join(' ')
}
