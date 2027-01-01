import { addSpecialists } from './agentProfiles.ts'
import type { RecordItem } from '../../shared/contracts.ts'
import { visibleTo, scheduleState } from '../../shared/libraryScope.ts'
import { duplicateName, restoreReference, saveReference } from './knowledge.ts'

import { runtime, type Runtime } from '../../shared/models.ts'
export type LibraryChange =
  | { action: 'runtime'; expected: RecordItem; id: string; value: Runtime }
  | { action: 'hireTeam'; expected: RecordItem[]; hires: RecordItem[] }
  | { action: 'addSpecialists'; expected: RecordItem[] }
  | ((
      | { action: 'save'; entry: RecordItem }
      | { action: 'restore'; id: string; version: number }
      | { action: 'remove'; id: string }
    ) & { shared?: boolean; expected?: RecordItem })

export function changeLibrary(
  rows: RecordItem[],
  repo: string,
  change: LibraryChange,
  now: number,
): RecordItem[] {
  if (change.action === 'hireTeam') {
    if (change.expected !== rows) throw Error('The roster changed. Review the team again.')
    return change.hires.reduce((next, entry) => {
      if (entry.kind !== 'Agents' || entry.repo !== repo)
        throw Error('Check the project before hiring.')
      return changeLibrary(next, repo, { action: 'save', entry, expected: undefined }, now)
    }, rows)
  }
  if (change.action === 'addSpecialists') {
    if (change.expected !== rows)
      throw Error('The roster changed. Check the available specialists again.')
    const next = addSpecialists(rows)
    if (next.length === rows.length) throw Error('All specialist profiles are already present.')
    return next
  }
  const id = change.action === 'save' ? change.entry.id : change.id
  const matches = rows.filter((row) => row.id === id)
  const current = matches[0]
  if (
    matches.length > 1 ||
    (current && !visibleTo(current, repo)) ||
    (!current && change.action !== 'save')
  )
    throw Error('Resource unavailable in this project.')
  if ('expected' in change && change.expected !== current)
    throw Error('The resource changed. Reopen it and try again.')
  if (change.action === 'runtime') {
    if (current.kind !== 'Agents') throw Error('Select an agent.')
    const { model, effort } = runtime.parse(change.value)
    // Speaking order and default assignments depend on roster position.
    return rows.map((row) => (row === current ? { ...row, model, effort } : row))
  }
  if (current && !current.repo && current.kind !== 'Agents' && !change.shared)
    throw Error('Confirm the change for all projects.')
  const others = rows.filter((row) => row.id !== id)
  if (change.action === 'remove') {
    if (
      current.kind === 'Agents' &&
      rows.some((r) => r.kind === 'Playbooks' && r.profile === current.name)
    )
      throw Error('Reassign playbooks that use this agent first.')
    if (rows.some((r) => r.kind === 'Automations' && r.body === id))
      throw Error('Remove the automation that uses this playbook first.')
    return others
  }
  if (change.action === 'restore') {
    const next = restoreReference(current, change.version, now)
    if (duplicateName(rows, next)) throw Error('Choose a unique name.')
    return [next, ...others]
  }
  const entry = { ...change.entry }
  if (current && (entry.kind !== current.kind || current.repo !== entry.repo))
    throw Error('Create a copy to change the project.')
  if (!current && entry.kind !== 'Agents') {
    // An all-projects session may supply its origin when creating a new resource.
    entry.repo = change.shared && entry.kind !== 'Automations' ? undefined : (entry.repo ?? repo)
    if (entry.repo !== undefined && (!entry.repo.trim() || entry.repo === 'All projects'))
      throw Error('Choose a project first.')
  }
  if (duplicateName(rows, entry)) throw Error('Choose a unique name.')
  if (entry.kind === 'Automations') {
    if (entry.repo !== repo) throw Error('Choose the current project for this schedule.')
    const status = scheduleState(rows, entry, now)
    if (status.state === 'blocked') throw Error(status.reason)
  }
  if (entry.kind === 'Knowledge') return [saveReference(current, entry, now), ...others]
  if (entry.kind !== 'Agents' || !current || entry.name === current.name) return [entry, ...others]
  const refers = (item: RecordItem) =>
    item.kind === 'Playbooks' &&
    item.profile === current.name &&
    (!current.repo || current.repo === item.repo)
  if (!change.shared && others.some((item) => refers(item) && !visibleTo(item, repo)))
    throw Error('Confirm the agent rename for linked projects.')
  return [entry, ...others.map((item) => (refers(item) ? { ...item, profile: entry.name } : item))]
}
