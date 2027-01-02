import { useInheritedModel } from '../workspace/inheritedModel'
import { useCallback, type Dispatch } from 'react'
import { SlidersHorizontal, Undo2, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { modelId } from '../../shared/models'
import { AgentRuntime } from '../workspace/AgentRuntime'
import { Portrait } from '../workspace/Crew'
import { agentRole } from '../tasks/identity'
import type { Plan } from './discussion'
import type { Settings, SettingsEvent } from './speakerSettings'

type Props = { plan: Plan; state: Settings; edit: Dispatch<SettingsEvent> }
export function SpeakingOrder({ plan, state, edit }: Props) {
  const inheritedModel = useInheritedModel()
  const selected = state.phase === 'editing' ? state.id : undefined
  const report = useCallback(
    (unsupported: boolean) => {
      if (selected) edit({ type: 'support', id: selected, unsupported })
    },
    [selected, edit],
  )
  return (
    <ol aria-label="Speaking order" className="divide-y">
      {plan.speakers.map(({ agent, assignments }, index) => {
        const { id, name } = agent
        const skipped = plan.limit !== null && index >= plan.limit
        const override = !skipped && state.saved.get(id)
        const value = override || { model: agent.model, effort: agent.effort || 'medium' }
        const open = state.phase === 'editing' && selected === id
        const draft = open ? state.draft : value
        const invalidModel = !modelId.optional().safeParse(draft.model).success
        const turns = Array.from(
          { length: plan.limit ?? plan.speakers.length },
          (_, n) => n,
        ).filter((n) => n % plan.speakers.length === index)
        const briefs = assignments.filter((s) => s.brief)
        return (
          <li key={id} data-skipped={skipped}>
            <Collapsible
              open={open}
              className="w-full min-w-0"
              onOpenChange={(show) =>
                edit(show ? { type: 'open', id, value } : { type: 'cancel', id })
              }
            >
              <CollapsibleTrigger asChild>
                <Button
                  size="sm"
                  variant="ghost"
                  className="speaker-row"
                  disabled={skipped || (!!selected && !open)}
                >
                  <Portrait name={agentRole(agent)} />
                  <span className="grid min-w-0 flex-1 gap-0.5 text-left">
                    <span className="truncate font-medium">
                      {!skipped && <span className="sr-only">Configure </span>}
                      {name}
                    </span>
                    <span className="truncate text-xs font-normal text-muted-foreground">
                      {skipped ? 'Skipped' : (draft.model || inheritedModel) + ' · ' + draft.effort}
                      {assignments.length > 0 && ' · ' + assignments.map((s) => s.role).join(', ')}
                    </span>
                  </span>
                  {override && <Badge variant="outline">Custom</Badge>}
                  {!skipped && (
                    <span className="flex gap-1">
                      <span className="sr-only">Turns </span>
                      {turns.map((n) => (
                        <span className="speaker-turn" key={n}>
                          {n + 1}
                        </span>
                      ))}
                    </span>
                  )}
                  <SlidersHorizontal className="size-3.5 text-muted-foreground" />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="grid gap-3 px-3 pt-1 pb-3">
                  {(agent.body || briefs.length > 0) && (
                    <div className="max-h-28 overflow-auto rounded-md bg-muted/60 p-2 text-xs whitespace-pre-wrap wrap-anywhere">
                      {agent.body}
                      {briefs.map((s) => '\n' + s.role + ' · ' + s.brief).join('')}
                    </div>
                  )}
                  <AgentRuntime
                    value={draft}
                    onChange={(patch) => edit({ type: 'change', id, patch })}
                    onInvalidChange={open ? report : ignore}
                  />
                  {invalidModel && (
                    <span role="alert">Use a valid model ID or leave it blank.</span>
                  )}
                  <div className="speaker-actions flex flex-wrap justify-end gap-1">
                    {override && (
                      <Button
                        size="xs"
                        variant="ghost"
                        className="mr-auto"
                        onClick={() => edit({ type: 'restore', id })}
                      >
                        <Undo2 />
                        Reset
                      </Button>
                    )}
                    <Button size="xs" variant="ghost" onClick={() => edit({ type: 'cancel', id })}>
                      Cancel
                    </Button>
                    <Button
                      size="xs"
                      variant="secondary"
                      disabled={!open || state.unsupported || invalidModel}
                      onClick={() => edit({ type: 'apply', id })}
                    >
                      <Check />
                      Apply to discussion
                    </Button>
                  </div>
                </div>
              </CollapsibleContent>
            </Collapsible>
          </li>
        )
      })}
    </ol>
  )
}

function ignore() {}
