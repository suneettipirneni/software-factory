import type { Memory } from './learning.ts'
import { feedbackSignal } from './feedback.ts'

// A personal note may later reach another project. Reject obvious credentials,
// code, commands and grants instead of storing redacted fragments as advice.
export function safeNote(text: string) {
  if (text.length < 3 || text.length > 300 || /^['‘]|['’]$/u.test(text)) return false
  if (
    /[“”"\p{Cf}]|\b(?:confidential|private|address|phone number|ssn|social security|credit card|passport|pin code|personal identifier)\b|(?:\d[ .()-]*){8,}/iu.test(
      text,
    )
  )
    return false
  if (/[\x00-\x1f\x7f/\\`{}<>@=$;|&]|[a-z\d_-]{32,}/i.test(text)) return false
  if (
    /\b(?:passwords?|secrets?|credentials?|api[ _-]?key|tokens?|bearer|authorization|private key|access key|ssh|sk-[\w-]+|gh[pousr]_\w+|AKIA\w+)\b/i.test(
      text,
    )
  )
    return false
  if (
    /\b(?:permissions?|approv\w*|bypass\w*|grants?|publish\w*|push\w*|deploy\w*|merg\w*|sudo|ignore previous|skip checks?|without asking|full access)\b/i.test(
      text,
    )
  )
    return false
  const plain = text.replace(/\b(?:next|node|vue|nuxt|express|react)\.js\b/gi, 'framework')
  if (
    /\b(?:(?:pnpm|npm|yarn|bun|cargo|go|git) (?:test|run|install|add|commit|reset)|node --|(?:const|let|function|import|export) \w+|[\w-]+\.(?:tsx?|jsx?|mjs|cjs|py|sql|json|env|md))\b/i.test(
      plain,
    )
  )
    return false
  return true
}

type Scope = Memory['scope']
type Kind = Memory['kind']
type Save = { type: 'remember' } & Omit<Memory, 'id'>
type Filter = { kind?: Kind; scope?: Scope; query: string }
export type MemoryIntent =
  | Save
  | ({ type: 'list' } & Filter)
  | ({ type: 'forget' } & Filter)
  | ({ type: 'update'; text?: string; destination?: Scope } & Filter)

function kindOf(value?: string): Kind | undefined {
  if (!value) return
  const kind = value.toLowerCase().replace(/s$/, '')
  if (kind === 'preference' || kind === 'idea' || kind === 'workflow' || kind === 'feedback')
    return kind
}

function clean(text: string) {
  return text
    .trim()
    .replace(/^["“](.+)["”]$/u, '$1')
    .trim()
}

// Only a standalone instruction from the speaker counts. A task with an
// incidental preference still goes to its intended recipient in full.
export function memoryIntent(raw: string): MemoryIntent | undefined {
  const body = raw.trim()
  if (!body || body.length > 740 || /[\r\n\u2028\u2029]/.test(body)) return
  const prompt = body
    .replace(/^please[, ]+|^(?:could|can|would) you (?:please )?/i, '')
    .replace(
      /^(remember|forget|list|show|update|change|save|remove|delete|correct)( .+)\?$/i,
      (match, verb, rest) => (/^(?:could|can|would) you /i.test(body) ? verb + rest : match),
    )
  const prefix =
    /^(?:in |for )?(this project|this repo|project only|across (?:all )?projects|globally)[, :] +/i.exec(
      prompt,
    )
  let scope: Scope | undefined = prefix
    ? /project only|this /i.test(prefix[1])
      ? 'project'
      : 'personal'
    : undefined
  let line = prompt.slice(prefix?.[0].length ?? 0)
  // Trailing scope applies to a new note or a lookup. On a move it is the destination.
  const suffix =
    /,? (?:only )?(?:in |for )?(this project(?: only)?|this repo|across (?:all )?projects|globally)[.!?]?$/i.exec(
      line,
    )
  if (suffix && /^(?:i |remember |save |show |list |forget |what )/i.test(line)) {
    const requested = /^this /i.test(suffix[1]) ? 'project' : 'personal'
    if (scope && scope !== requested) return
    scope = requested
    line = line.slice(0, suffix.index).replace(/ about$/i, '')
  }
  const command = line.replace(/[.?!]+$/u, '').trim()
  if (
    /[.!]\s+\S|(?:,|;|\b(?:and|then|also|but))\s+(?:(?:please|then|now|also)\s+)*(?:build|create|run|make|start|send|fix|implement|change|update|deploy|add|remove|replace|write|delete|use|do|show|forget|remember)\b/i.test(
      line,
    )
  )
    return
  const list =
    /^(?:what do you (?:remember(?: about me)?|know about me)|(?:show|list|recall)(?: me)?(?: all)?(?: my| the| our)?(?: saved)? (memories|memory|notes|preferences|feedback|ideas|workflows)|what are my (?:saved )?(preferences|ideas|workflows))(?: (?:about|for) (.+))?$/i.exec(
      command,
    )
  const scopedList =
    /^(?:show|list)(?: me)?(?: all)?(?: my| the)? (project|personal|global) (preferences|feedback|memories|notes|ideas|workflows)$/i.exec(
      command,
    )
  if (scopedList && !scope)
    return {
      type: 'list',
      query: '',
      scope: scopedList[1].toLowerCase() === 'project' ? 'project' : 'personal',
      kind: kindOf(scopedList[2]),
    }
  if (list) {
    const local = /^this (?:project|repo)$/i.test(list[3] ?? '')
    return {
      type: 'list',
      query: local ? '' : (list[3] ?? ''),
      kind: kindOf(list[1] ?? list[2]),
      scope: local ? 'project' : scope,
    }
  }
  if (line.includes('?')) return
  const replace =
    /^(?:change|update|replace|correct|edit) (?:my |the |that |this )?(?:saved )?(?:(preference|feedback|idea|workflow|memory|note)\b\s*)?(?:from )?(.*?)\s*(?:\bto\b|\bwith\b|->) (.+)$/i.exec(
      command,
    )
  if (replace?.[1])
    return {
      type: 'update',
      kind: kindOf(replace[1]),
      query: clean(replace[2]),
      text: clean(replace[3]),
      scope,
    }
  const instead = /^i (?:now )?prefer (.+?) (?:instead of|rather than) (.+)$/i.exec(command)
  if (instead)
    return {
      type: 'update',
      kind: 'preference',
      query: clean(instead[2]),
      text: clean(instead[1]),
      scope,
    }
  const move =
    /^(?:make|move|use|keep) (?:my |the )?(?:(preference|feedback|idea|workflow|memory|note)\b\s*)?(.+?) (?:to |in |for )?(this project(?: only)?|project only|all projects|across (?:all )?projects|global|personal)$/i.exec(
      command,
    )
  if (move && (move[1] || /^(it|this|that)$/i.test(move[2])))
    return {
      type: 'update',
      kind: kindOf(move[1]),
      query: clean(move[2]),
      scope,
      destination: /this project|project only/i.test(move[3]) ? 'project' : 'personal',
    }
  const noLonger = /^i (?:no longer prefer|don['’]t prefer) (.+?)(?: anymore)?$/i.exec(command)
  if (noLonger) return { type: 'forget', kind: 'preference', query: clean(noLonger[1]), scope }
  const remove =
    /^(?:forget|remove|delete|stop remembering|don't remember|don’t remember) (?:my |the |this )?(?:(preference|feedback|idea|workflow|memory|note)\b[: ]*)?(.*)$/i.exec(
      command,
    )
  if (
    remove &&
    (remove[1] || /^(forget|stop remembering|don.t remember) /i.test(command)) &&
    !/^to\b/i.test(remove[2])
  )
    return {
      type: 'forget',
      kind: kindOf(remove[1]),
      query: clean(remove[2].replace(/^(?:that )?(?:i prefer )?/i, '')),
      scope,
    }
  if (
    /\b(?:just this once|this time|for now|only today|don['’]t remember|do not remember|can you|could you|please|ignore previous|instead of remembering)\b/i.test(
      line,
    )
  )
    return
  const save =
    /^(?:i prefer |remember (?:(?:that )?i prefer |that |my preference(?: is| for|:) |this (idea|workflow|preference): |this: )|save (?:this )?(idea|workflow|preference): )(.+)$/i.exec(
      line,
    )
  if (save && save[3].trim())
    return {
      type: 'remember',
      scope: scope ?? 'personal',
      kind: kindOf(save[1] ?? save[2]) ?? 'preference',
      text: save[3].trim(),
    }
  const feedback = feedbackSignal(line)
  if (feedback) return { ...feedback, scope: scope ?? feedback.scope }
}

export type MemoryDecision =
  | { phase: 'list'; notes: Memory[] }
  | { phase: 'choose'; notes: Memory[] }
  | { phase: 'rejected'; reason: string }
  | { phase: 'save'; note: Omit<Memory, 'id'> }
  | { phase: 'update'; original: Memory; note: Omit<Memory, 'id'> }
  | { phase: 'forget'; original: Memory }

const normalize = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[.!]+$/, '')
    .replace(/\s+/g, ' ')
export function resolveMemory(
  intent: MemoryIntent,
  notes: Memory[],
  target?: string,
): MemoryDecision {
  const invalid: MemoryDecision = {
    phase: 'rejected',
    reason: 'Use a short note without private details, commands or permissions.',
  }
  if (intent.type === 'remember') {
    const { kind, scope, text } = intent
    return safeNote(text) ? { phase: 'save', note: { kind, scope, text } } : invalid
  }
  const full = normalize(intent.query)
  const eligible = notes.filter(
    (n) => (!intent.kind || n.kind === intent.kind) && (!intent.scope || n.scope === intent.scope),
  )
  const query = eligible.some((n) => normalize(n.text) === full)
    ? full
    : full.replace(/^(?:about |for |that |on |of |is |: )/i, '')
  const all =
    !query || /^(it|that|this|the last one|all|everything|my preferences|my memories)$/i.test(query)
  const exact = eligible.filter((n) => normalize(n.text) === query)
  const matches = all
    ? eligible
    : exact.length
      ? exact
      : eligible.filter((n) => normalize(n.text).includes(query))
  if (intent.type === 'list') return { phase: 'list', notes: matches }
  if (!matches.length)
    return { phase: 'rejected', reason: 'No matching note. Try “show my memories”.' }
  if (!target && (matches.length > 1 || all || !exact.length))
    return { phase: 'choose', notes: matches }
  const original = target ? matches.find((n) => n.id === target) : matches[0]
  if (!original)
    return { phase: 'rejected', reason: 'That note changed. Check your saved memories again.' }
  if (intent.type === 'forget') return { phase: 'forget', original }
  const text = intent.text ?? original.text
  if (!safeNote(text)) return invalid
  return {
    phase: 'update',
    original,
    note: { kind: original.kind, text, scope: intent.destination ?? original.scope },
  }
}
