import { useReducer, useState, useRef } from 'react'
import { ArrowLeftRight, AtSign } from 'lucide-react'
import type { RecordItem } from '../../shared/contracts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Portrait } from '../workspace/Crew'
import { agentRole } from '../tasks/identity'
import { pickRecipients, prepareRecipients, profileChoices } from './pickRecipients'

export function RecipientPicker({
  repo,
  agents,
  draft,
  apply,
}: {
  repo: string
  agents: RecordItem[]
  draft: string
  apply: (body: string) => void
}) {
  const [state, dispatch] = useReducer(pickRecipients, { phase: 'closed' })
  const applied = useRef(false)
  const [filter, search] = useState('')
  const open = state.phase === 'choosing'
  const profiles = profileChoices(repo, agents)
  const snapshot = { draft, profiles: profiles.map(({ name, id }) => ({ name, id })) }
  const choice = prepareRecipients(state, snapshot)
  const selected = open ? state.selected : []
  const visible = profiles.filter((a) =>
    [a.name, a.jobTitle, agentRole(a), ...(a.expertise ?? [])]
      .join(' ')
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  )
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) applied.current = false
        search('')
        dispatch(next ? { type: 'open', snapshot } : { type: 'close' })
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" title="Choose agents" aria-label="Choose agents">
          <AtSign />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        onCloseAutoFocus={(event) => {
          // Slate already moved the caret to the new question. Escape and
          // outside dismissal retain the normal popover focus behavior.
          if (applied.current) event.preventDefault()
        }}
        side="top"
        align="start"
        collisionPadding={8}
        aria-label="Choose agents"
        className="w-[min(21rem,calc(100vw-16px))] max-h-[var(--radix-popover-content-available-height)] gap-2 p-2"
      >
        <PopoverTitle className="px-1 text-sm">Who should reply?</PopoverTitle>
        <Input
          aria-label="Find agents"
          placeholder="Search by name, job or expertise"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        <div className="scroll-fade-y min-h-0 max-h-56 overflow-y-auto">
          {visible.map((agent) => {
            const index = selected.indexOf(agent.id)
            const role = agentRole(agent)
            return (
              <Button
                variant="ghost"
                key={agent.id}
                aria-label={agent.name}
                aria-pressed={index >= 0}
                disabled={index < 0 && selected.length >= 2}
                className="w-full justify-start gap-2 px-2 aria-pressed:bg-accent"
                onClick={() => dispatch({ type: 'toggle', id: agent.id })}
              >
                <span className="size-6 shrink-0">
                  <Portrait name={role} />
                </span>
                <span className="truncate">{agent.name}</span>
                {role !== agent.name && (
                  <span className="text-xs text-muted-foreground">{agent.jobTitle ?? role}</span>
                )}
                {index >= 0 && (
                  <span className="ml-auto grid size-5 place-items-center rounded-full bg-primary text-xs text-primary-foreground">
                    {index + 1}
                  </span>
                )}
              </Button>
            )
          })}
          {!visible.length && (
            <p className="p-2 text-xs text-muted-foreground">No matching agents</p>
          )}
        </div>
        <div className="flex min-w-0 items-center gap-1 border-t px-1 pt-2 text-xs">
          {choice.phase === 'blocked' ? (
            <span role="alert">{choice.reason}</span>
          ) : (
            <span role="status" className="truncate">
              {choice.phase === 'ready' && choice.names.length
                ? choice.names.join(' → ')
                : 'Choose up to two agents'}
            </span>
          )}
          {selected.length === 2 && (
            <Button
              size="icon-xs"
              variant="ghost"
              className="ml-auto"
              aria-label="Reverse reply order"
              onClick={() => dispatch({ type: 'reverse' })}
            >
              <ArrowLeftRight />
            </Button>
          )}
        </div>
        <p className="px-1 text-xs text-muted-foreground">
          Edit mentions here. Choose Ask in the composer to get a reply.
        </p>
        <Button
          size="sm"
          disabled={choice.phase !== 'ready' || choice.body === draft}
          onClick={() => {
            if (choice.phase !== 'ready') return
            applied.current = true
            dispatch({ type: 'close' })
            apply(choice.body)
          }}
        >
          {selected.length ? 'Apply mentions' : 'Remove mentions'}
        </Button>
      </PopoverContent>
    </Popover>
  )
}
