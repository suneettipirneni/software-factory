import { agentRole } from '../../shared/pipelines.ts'
import { referencesIntro, workspaceReminder } from '../../shared/sessionPrompt.ts'
import { referenceHeader } from '../../shared/reference.ts'
import type { RecordItem, ReferenceReceipt } from '../../shared/contracts.ts'

export function composePrompt(
  title: string,
  instructions: string,
  profile: RecordItem,
  playbook?: RecordItem,
  notes: RecordItem[] = [],
) {
  let prompt = [
    'Work as the ' +
      agentRole(profile) +
      (profile.name === agentRole(profile) ? '' : ' named ' + profile.name) +
      ' in Software Factory.',
    profile.jobTitle && 'Job title · ' + profile.jobTitle,
    profile.expertise?.length && 'Expertise · ' + profile.expertise.join(', '),
    profile.body,
    'Task\n' + title,
    playbook && 'Playbook · ' + playbook.name + '\n' + playbook.body,
    instructions,
  ]
    .filter(Boolean)
    .join('\n\n')
  const referenceReceipts: ReferenceReceipt[] = []
  if (notes.length) prompt += referencesIntro
  for (const note of notes) {
    const { id, name, repo, savedAt, body } = note
    const version = (note.history?.length ?? 0) + 1
    prompt += '\n\n' + referenceHeader(version, name)
    const start = prompt.length
    prompt += body
    referenceReceipts.push({ id, name, version, repo, savedAt, start, end: prompt.length })
  }
  prompt += workspaceReminder
  return { prompt, referenceReceipts }
}

export function buildPrompt(...args: Parameters<typeof composePrompt>) {
  return composePrompt(...args).prompt
}
