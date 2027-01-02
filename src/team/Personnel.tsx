import { hasActiveWork } from '../../shared/production/contracts'
import { installed } from '../../shared/production/training'
import { useRef, useState } from 'react'
import { Button, Pressable } from '@/components/ui/button'
import { Users } from 'lucide-react'
import { toast } from 'sonner'
import { agentRole } from '../../shared/pipelines'
import type { RecordItem, TeamDraft } from '../../shared/contracts'
import { colleague } from '../workspace/agentProfiles'
import type { Library } from '../workspace/library'
import { flushWrites } from '../workspace/storage'
import { useProjectWork } from '../production/ProjectWork'
import { staffingRequest } from './staffingRequest'
import { trainingRequest } from './trainingRequest'

export function usePersonnel(
  draft: TeamDraft | undefined,
  library: Library,
  pool: RecordItem[],
  person: RecordItem | undefined,
  focus: () => void,
) {
  const { desk, run } = useProjectWork()
  const [chosen, choose] = useState<{ draft: TeamDraft; id: string }>()
  const saving = useRef(false)
  const hireFor = useRef<{ draft: TeamDraft; person: RecordItem } | undefined>(undefined)
  const [ordinary, postOnly] = useState<TeamDraft>()
  const [pending, set] = useState(false)
  const training =
    draft && trainingRequest(draft.body, pool, desk.data?.experience?.skills ?? [], person)
  const request =
    draft && !training
      ? staffingRequest(
          draft.body,
          pool.map((a) => ({
            ...a,
            expertise: [
              ...(a.expertise ?? []),
              ...installed(desk.data?.experience?.skills, a.id).map((s) => s.name),
            ],
          })),
          chosen?.draft === draft ? chosen.id : undefined,
        )
      : undefined
  if ((!training && !request) || ordinary === draft) return
  const busy = !desk.data || desk.phase === 'writing' || pending
  const working = desk.data && hasActiveWork(desk.data)
  const action = training?.action
  const blocked = busy || (!action && request?.phase !== 'assign' && request?.phase !== 'hire')
  const label = training
    ? action?.remove
      ? 'Remove skill'
      : 'Train'
    : request?.phase === 'hire'
      ? 'Hire'
      : request?.phase === 'assign'
        ? { include: 'Prioritize', exclude: 'Exclude', auto: 'Auto assign' }[request.mode]
        : 'Choose'
  let summary = training?.summary
  if (request?.phase === 'assign') {
    const job = request.person.jobTitle ?? agentRole(request.person)
    summary =
      request.person.name +
      ' · ' +
      job +
      ' · ' +
      {
        include: 'Prioritize on this project',
        exclude: working ? 'Exclude from new assignments' : 'Off this project only',
        auto: 'Return to automatic assignment',
      }[request.mode]
  }
  if (request?.phase === 'hire')
    summary =
      'New ' +
      request.template.jobTitle.toLowerCase() +
      ' · ' +
      request.template.expertise.join(', ') +
      ' · This project'
  if (request?.phase === 'unknown')
    summary = 'I couldn’t find ' + request.subject + '. Use a teammate’s name or job title.'
  if (request?.phase === 'choose') summary = 'Which teammate do you mean?'
  if (working && (request?.phase === 'assign' || request?.phase === 'hire'))
    summary += ' · Current assignments won’t change.'
  const hint = (
    <div
      role="region"
      aria-label="Team changes"
      className="max-h-[24dvh] overflow-y-auto px-2 py-1 text-xs text-muted-foreground"
    >
      <div className="flex items-center gap-2" role="status">
        <Users size={14} />
        {summary}
      </div>
      <Button
        size="xs"
        variant="link"
        disabled={pending}
        onClick={() => {
          postOnly(draft)
          focus()
        }}
      >
        Send as message instead
      </Button>
      {request?.phase === 'choose' &&
        draft &&
        request.people.map((p) => (
          <Pressable
            type="button"
            key={p.id}
            className="block w-full cursor-pointer rounded px-2 py-1.5 text-left hover:bg-muted"
            onClick={() => {
              choose({ draft, id: p.id })
              focus()
            }}
          >
            <strong>{p.name}</strong> · {p.jobTitle ?? agentRole(p)} · {p.expertise?.join(', ')}
          </Pressable>
        ))}
    </div>
  )
  async function apply() {
    if (blocked || saving.current) return
    saving.current = true
    set(true)
    try {
      if (action) {
        const updated = await run(action)
        if (!updated)
          throw Error('Couldn’t confirm the skill change. Refresh the project to check.')
        return (
          (action.remove ? 'Removed skills · ' : 'Updated skills · ') +
          training!.summary.replace(/^(Train |Remove from )/, '')
        )
      }
      if (request?.phase === 'hire' && draft) {
        const existing = hireFor.current?.draft === draft ? hireFor.current.person : undefined
        const hire =
          existing ?? colleague(library.data, { ...request.template, repo: library.repo })
        if (!existing) {
          if (!library.save(hire)) return
          hireFor.current = { draft, person: hire }
        } else if (!library.data.some((a) => a.id === hire.id && a.name === hire.name)) {
          throw Error('The roster changed. Check Project team before hiring again.')
        }
        await flushWrites()
        return (
          hire.name +
          ' joined this project as a ' +
          hire.jobTitle!.toLowerCase() +
          '.' +
          (working ? ' Current teams stay together.' : '')
        )
      }
      if (request?.phase === 'assign') {
        const updated = await run({ type: 'staff', id: request.person.id, mode: request.mode })
        if (!updated) throw Error('Couldn’t confirm the assignment. Refresh the project to check.')
        const who = request.person.name
        if (working && request.mode === 'exclude')
          return (
            who + ' won’t be assigned new work on this project. Current assignments are unchanged.'
          )
        return request.mode === 'include'
          ? who + ' is now a first choice for this project.'
          : request.mode === 'exclude'
            ? who + ' is off this project. You can still message them directly.'
            : who + ' is back in automatic assignment.'
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Check the project team before retrying.',
      )
    } finally {
      set(false)
      saving.current = false
    }
  }
  return { hint, label, apply, blocked, trainingScope: action?.scope }
}
