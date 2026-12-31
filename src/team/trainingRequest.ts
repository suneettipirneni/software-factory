import type { RecordItem } from '../../shared/contracts.ts'
import {
  catalogSkill,
  trainingChange,
  type Skill,
  type TrainingChange,
} from '../../shared/production/training.ts'

export function trainingRequest(
  text: string,
  pool: RecordItem[],
  skills: Skill[],
  dm?: RecordItem,
): { summary: string; action?: TrainingChange } | undefined {
  if (text.length > 2000 || /[\r\n]/.test(text)) return
  let body = text
    .trim()
    .replace(/[.?!]+$/, '')
    .replace(/^(?:(?:can|could|would) (?:you|we) |let['’]s |please )+/i, '')
  const global = / (?:globally|across (?:all )?projects|for all projects)$/i
  const scope = global.test(body) ? 'global' : 'project'
  body = body.replace(global, '').replace(/ (?:for|in|on) this project$/i, '')
  const direct = dm && /^(?:learn|install|forget|uninstall) (.+)$/i.exec(body)
  const named = /^(?:train|upskill|teach) @?([^:,]+?) (?:on |in |to use |how to use )?(.+)$/i.exec(
    body,
  )
  const install =
    /^(?:install|uninstall|remove|add) (.+?) (?:skills? )?(?:for|from|to|on) @?([^:,]+?)(?:['’]s skills)?$/i.exec(
      body,
    )
  const addressed = /^@?([^,:]+),? (?:please )?(?:learn|forget|install|uninstall) (.+)$/i.exec(body)
  if (!direct && !named && !addressed && !install) return
  if (
    direct &&
    /^(?:forget|install|uninstall) /i.test(body) &&
    !/(?:^| )skills?\b/i.test(body) &&
    !catalogSkill(direct[1]) &&
    !skills.some((s) => s.name.toLowerCase() === direct[1].toLowerCase())
  )
    return
  const name = direct ? dm!.name : (named?.[1] ?? addressed?.[1] ?? install![2])
  const matches = pool.filter((a) => a.name.toLowerCase() === name.toLowerCase())
  if (matches.length !== 1) return
  const person = matches[0]
  const forget =
    /^(forget|uninstall|remove) /i.test(body) ||
    (!!addressed && /\b(forget|uninstall) /i.test(body))
  const subject = (direct?.[1] ?? named?.[2] ?? addressed?.[2] ?? install![1]).replace(
    /^(?:the )?skill /i,
    '',
  )
  const [list, ...detail] = subject.split(/:\s+/)
  const advice = detail.join(': ').trim()
  const names = [
    ...new Map(
      list
        .replace(/ skills?$/i, '')
        .split(/,\s*(?:and )?|\s+and\s+/i)
        .map((label) => {
          const value = label.trim()
          return [value.toLowerCase(), value] as const
        }),
    ).values(),
  ]
  if (
    install &&
    !/\b(?:skill|install|uninstall)\b/i.test(body) &&
    !names.every((name) => catalogSkill(name))
  )
    return
  if (
    !names.length ||
    names.some((n) => /\b(?:and|but|except|unless|then|to|for|instead|using|with)\b/i.test(n))
  )
    return
  // Plain-language work and memory requests must not become profile edits.
  const explicit = /\bskills?\b/i.test(body)
  if (direct && forget && !explicit) return
  if (
    (direct || addressed || names.length > 1) &&
    !explicit &&
    !names.every((n) => catalogSkill(n))
  )
    return
  if (
    names.some((n) =>
      /^(?:how|what|why|build|fix|add|send|deploy|create|make|write|implement|update|change|review|ship|use|check|test|the|about|that)\b/i.test(
        n,
      ),
    )
  )
    return
  const lessons = []
  for (const name of names) {
    const known = catalogSkill(name)
    const label = known?.[0] ?? name
    const prior = skills.find(
      (s) =>
        s.scope === scope && s.agent === person.id && s.name.toLowerCase() === label.toLowerCase(),
    )
    if (forget && !prior)
      return {
        summary:
          person.name +
          ' has no ' +
          label +
          ' skill in ' +
          (scope === 'global' ? 'global skills.' : 'this project.'),
      }
    const guide =
      advice ||
      prior?.guide ||
      known?.[1] ||
      'Use ' +
        label +
        ' when relevant to your role. Check the project conventions and verify behavior before recommending changes.'
    lessons.push({ name: label, guide, previous: prior?.id })
  }
  const parsed = trainingChange.safeParse({
    type: 'training',
    agent: person.id,
    scope,
    lessons,
    remove: forget,
  })
  if (!parsed.success)
    return { summary: 'Use short skill names and leave out private paths or credentials.' }
  return {
    action: parsed.data,
    summary:
      (forget ? 'Remove from ' : 'Train ') +
      person.name +
      ' · ' +
      lessons.map((l) => l.name).join(', ') +
      ' · ' +
      (scope === 'global' ? 'All projects' : 'This project'),
  }
}
