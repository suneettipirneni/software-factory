import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { ArrowLeft, Sparkles, UserRound } from 'lucide-react'
import { Fragment, useLayoutEffect, useRef, type Dispatch } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { Library } from '../workspace/library'
import { projectBrief } from './teamBrief'
import { flushWrites, starterOverview } from '../workspace/storage'
import { Portrait } from '../workspace/Crew'
import { useProjectWork } from '../production/ProjectWork'
import { matchesExpertise, teamMembers } from '../../shared/production/staffing'
import {
  teamContext,
  duties,
  planTeam,
  planTransition,
  seats,
  selection,
  type Planning,
} from './projectTeam'

export function TeamPlanner({
  state,
  send,
  library,
  project,
}: {
  state: Planning
  send: Dispatch<Parameters<typeof planTransition>[1]>
  library: Library
  project: string
}) {
  const { desk, run } = useProjectWork()
  const data = desk.data!
  const request = useRef(0)
  const busy = useRef(false)
  const first = useRef<HTMLButtonElement>(null)
  const prompt = useRef<HTMLTextAreaElement>(null)
  const previous = useRef(state.phase)
  const saving = state.phase === 'saving'
  useLayoutEffect(
    () => () => {
      request.current++
    },
    [project],
  )
  useLayoutEffect(() => {
    if (state.phase === 'preview' && previous.current !== 'preview') first.current?.focus()
    if (state.phase === 'brief' && previous.current !== 'brief') prompt.current?.focus()
    previous.current = state.phase
  }, [state.phase])
  const detected = projectBrief(starterOverview, data.experience?.stack)
  const draft = state.detected ? detected : state.brief
  const automatic = !draft.trim() && !!detected
  function generate() {
    if (state.phase !== 'brief') return
    const brief = automatic ? detected : draft
    if (!brief.trim()) return
    if (automatic || state.detected) send({ type: 'edit', brief, detected: true })
    send({ type: 'generate', plan: planTeam(library.data, project, brief, data, state.previous) })
  }
  if (state.phase === 'brief')
    return (
      <div className="grid gap-2 border-b pb-3">
        <label className="text-sm font-medium" htmlFor="team-brief">
          What are you building?
        </label>
        <Textarea
          ref={prompt}
          id="team-brief"
          value={draft}
          onChange={(e) => send({ type: 'edit', brief: e.target.value })}
          maxLength={6000}
          className="max-h-36 min-h-16 text-sm"
          placeholder="An iPhone app with a payments API and a reporting dashboard…"
        />
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-[1_1_180px] text-xs text-muted-foreground">
            {automatic
              ? detected
              : state.previous?.edited.length
                ? 'Your role choices stay in place when available.'
                : 'Match your requirements to skills and your project stack.'}
          </span>
          <Button type="button" size="sm" disabled={!automatic && !draft.trim()} onClick={generate}>
            <Sparkles />
            {automatic ? 'Use this project' : state.previous ? 'Update preview' : 'Generate team'}
          </Button>
        </div>
      </div>
    )
  const { plan } = state
  const { crew, hires } = selection(plan)
  const selected = teamMembers(crew)
  const ids = new Set(selected.map((p) => p.id))
  const demoted = library.data.filter(
    (row) =>
      row.kind === 'Agents' &&
      (!row.repo || row.repo === project) &&
      data.staffing?.included.includes(row.id) &&
      !ids.has(row.id),
  )
  const context = teamContext(data)
  const stale =
    state.phase === 'failed' || plan.context !== context || plan.library !== library.data
  const disabled =
    saving || data.trials.some((t) => t.phase === 'running') || desk.phase === 'writing'
  async function save() {
    if (busy.current || disabled || stale) return
    const token = ++request.current
    const event = { type: 'save' as const, token, context, library: library.data }
    if (planTransition(state, event).phase !== 'saving') return
    busy.current = true
    send(event)
    let hired = false
    try {
      if (hires.length) {
        if (!library.hireTeam(hires)) throw Error('The roster changed. Review your team again.')
        hired = true
      }
      await flushWrites()
      if (request.current !== token) return
      const saved = await run({ type: 'prioritizeTeam', crew })
      if (request.current !== token) return
      if (!saved) throw Error('Team priorities weren’t confirmed. Refresh before trying again.')
      send({ type: 'saved', token })
      toast.success('Saved your team for future project goals.')
    } catch (error) {
      if (request.current !== token) return
      send({
        type: 'failed',
        token,
        error:
          (hired ? 'New profiles were added locally. ' : '') +
          (error instanceof Error ? error.message : 'Unable to save this team.'),
      })
    } finally {
      busy.current = false
    }
  }
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          ref={first}
          type="button"
          variant="ghost"
          size="sm"
          disabled={saving}
          onClick={() => send({ type: 'edit', brief: state.brief, detected: state.detected })}
        >
          <ArrowLeft />
          Edit requirements
        </Button>
        <span role="status" className="text-xs text-muted-foreground">
          {selected.length} selected · {hires.length} new
        </span>
      </div>
      <p className="my-2 line-clamp-2 text-sm wrap-anywhere" title={state.brief}>
        {state.brief}
      </p>
      <fieldset disabled={saving || stale} className="min-w-0 divide-y border-y">
        <legend className="sr-only">Suggested team</legend>
        {seats.map((duty) => {
          const current = plan.picks[duty]
          const options = plan.options[duty]
          return (
            <div key={duty} className="plan-seat grid min-w-0 items-center gap-x-4 gap-y-1.5 py-3">
              <label
                className="flex items-center gap-2.5 text-[13px] font-medium [&>.agent-face]:size-8"
                htmlFor={'seat-' + duty}
              >
                {current ? (
                  <Portrait name={current.person.role} />
                ) : (
                  <span
                    aria-hidden
                    className="grid size-8 place-items-center text-muted-foreground"
                  >
                    <UserRound size={17} />
                  </span>
                )}
                {duties[duty]}
              </label>
              <div className="plan-choice grid min-w-0 items-center gap-x-5 gap-y-1.5">
                <NativeSelect
                  id={'seat-' + duty}
                  value={current?.person.id ?? ''}
                  className="w-full min-w-0"
                  onChange={(e) => send({ type: 'pick', duty, id: e.target.value })}
                >
                  <NativeSelectOption value="">Auto assign</NativeSelectOption>
                  {options.map(({ person, hire }) => (
                    <NativeSelectOption
                      key={person.id}
                      value={person.id}
                      disabled={ids.has(person.id) && current?.person.id !== person.id}
                    >
                      {person.name}
                      {hire && ' (new)'}
                      {person.jobTitle && ' · ' + person.jobTitle}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                {current && (
                  <p className="text-xs leading-5 text-muted-foreground wrap-anywhere">
                    {current.person.expertise.length
                      ? current.person.expertise.map((label, i) => (
                          <Fragment key={label}>
                            {i > 0 && ' · '}
                            {matchesExpertise(label, plan.matches) ? (
                              <strong className="font-medium text-foreground">{label}</strong>
                            ) : (
                              label
                            )}
                          </Fragment>
                        ))
                      : current.person.role}
                  </p>
                )}
              </div>
            </div>
          )
        })}
      </fieldset>
      <div className="mt-3 grid gap-2 text-xs text-muted-foreground">
        <p>Future goals will favor this team. Saving won’t start work.</p>
        {demoted.length > 0 && (
          <p className="text-foreground wrap-anywhere">
            Back to auto assign: {demoted.map((p) => p.name).join(', ')}.
          </p>
        )}
        {!crew.builders.length && <p role="alert">Choose at least one builder.</p>}
        {!saving && stale && (
          <p role="alert">
            {state.phase === 'failed'
              ? state.error
              : 'The project changed. Generate a fresh team before saving.'}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {stale && !saving ? (
            <Button
              size="sm"
              disabled={disabled}
              onClick={async () => {
                const token = ++request.current
                const updated = await run({ type: 'read' })
                if (updated && request.current === token) {
                  const detectedBrief = projectBrief(starterOverview, updated.experience?.stack)
                  send({
                    type: 'refresh',
                    previous: plan,
                    detectedBrief,
                    plan: planTeam(
                      library.data,
                      project,
                      state.detected ? detectedBrief : state.brief,
                      updated,
                      plan,
                    ),
                  })
                }
              }}
            >
              Refresh team
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={disabled || !crew.builders.length}
              onClick={save}
            >
              {saving ? 'Saving…' : 'Save team'}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
