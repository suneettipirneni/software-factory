import type { RecordItem } from '../../shared/contracts.ts'
import { agentRole } from '../../shared/pipelines.ts'
import { specialistProfiles } from '../workspace/specialistProfiles.ts'

type Assignment = 'include' | 'exclude' | 'auto'
type Request =
  | { phase: 'choose'; mode: Assignment; people: RecordItem[] }
  | { phase: 'assign'; mode: Assignment; person: RecordItem }
  | { phase: 'hire'; template: (typeof specialistProfiles)[number] }
  | { phase: 'unknown'; subject: string }

function normalized(text: string) {
  return text
    .toLowerCase()
    .replace(/[-\s]+/g, ' ')
    .replace(/\b(front|back) end\b/g, '$1end')
    .replace(/\bdeveloper\b/g, 'engineer')
    .replace(/\bquality assurance\b/g, 'qa')
    .trim()
}

// Only direct requests from the current composer are actionable. A quoted
// instruction, feature brief or issue assignment must continue through chat.
export function staffingRequest(
  text: string,
  pool: RecordItem[],
  selected?: string,
): Request | undefined {
  if (text.length > 240 || /[\r\n]/.test(text)) return
  const body = text
    .trim()
    .replace(/[.!?]+$/, '')
    .replace(/,? please$/i, '')
    .replace(/^(?:hey (?:team|folks)[,!]? )?/i, '')
    .replace(/^(?:(?:can|could|would) (?:you|we) |let['’]s |please,? )+/i, '')
  const command =
    /^(add|invite|bring on|bring in|bring back|bring|put|pull in|pull|hire|remove|drop|take|rotate out|move|unassign|exclude|prioritize|auto[- ]assign|we need|i need) (.+)$/i.exec(
      body,
    )
  if (!command) return
  const verb = command[1].toLowerCase()
  const tail = command[2].trim()
  const scope =
    / (back )?(to|on|onto|into|for|off|from) (?:(?:the|this|our|my) )?(?:project team|team|project|crew|rotation|roster)$/i.exec(
      tail,
    )
  const auto = / (?:back )?(?:to|on) auto(?:[- ]?assign(?:ment)?)?$/i.exec(tail)
  const suffix = scope ?? auto
  const target = (suffix ? tail.slice(0, suffix.index) : tail)
    .replace(/^(?:an?|the|our) /i, '')
    .replace(/^@/, '')
    .trim()
  if (!target || /\b(?:and|or|then|but|instead|except|unless)\b|[,;:]/i.test(target)) return
  const away = /^(remove|drop|rotate out|unassign|exclude)$/.test(verb)
  const off = /^(off|from)$/i.test(scope?.[2] ?? '')
  if (scope && ((away && !off) || (!away && off && !['take', 'move', 'pull'].includes(verb))))
    return
  if (!suffix && ['take', 'move', 'put', 'bring', 'pull'].includes(verb)) return
  const mode = auto || verb.startsWith('auto') ? 'auto' : away || off ? 'exclude' : 'include'
  const subject = normalized(target.replace(/^(?:another|one more|new|additional) /i, ''))
  const templates = specialistProfiles.filter((p) => normalized(p.jobTitle) === subject)
  if (
    mode === 'include' &&
    (verb === 'hire' || /^(another|one more|new|additional) /i.test(target)) &&
    templates.length === 1
  )
    return { phase: 'hire', template: templates[0] }
  const named = pool.filter((p) => p.name.toLowerCase() === target.toLowerCase())
  const title = pool.filter((p) => normalized(p.jobTitle ?? agentRole(p)) === subject)
  const expertise = /^(?:someone|specialist) (?:with|who knows|for) (.+)$/i.exec(target)?.[1]
  const people = named.length
    ? named
    : title.length
      ? title
      : pool.filter((p) => {
          if (expertise)
            return p.expertise?.some((label) => normalized(label) === normalized(expertise))
          if (subject === 'qa' || subject === 'tester') return agentRole(p) === 'Tester'
          return (
            ['engineer', 'manager', 'reviewer', 'designer'].includes(subject) &&
            normalized(p.jobTitle ?? agentRole(p)).endsWith(subject)
          )
        })
  if (!people.length)
    return scope &&
      (tail.startsWith('@') || /(?:team|roster|crew)$/i.test(tail)) &&
      /^@?[\p{L}.'’-]+$/u.test(target) &&
      !['it', 'this', 'that', 'me', 'us', 'them'].includes(subject)
      ? { phase: 'unknown', subject: target }
      : undefined
  if (!scope && /need$/.test(verb) && named.length) return
  if (!suffix && !named.length && !title.length && !expertise && !/^(an?|the|our) /i.test(tail))
    return
  const person = people.length === 1 ? people[0] : people.find((p) => p.id === selected)
  return person ? { phase: 'assign', mode, person } : { phase: 'choose', mode, people }
}
