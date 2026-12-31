import { useState } from 'react'
import {
  ArrowUpRight,
  CalendarDays,
  CircleDot,
  Layers,
  Link2,
  SquareTerminal,
  Target,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { copy } from '../transcript/copy'
import { insertLink, shortCode, type WorkIndex, type WorkLink } from './workLinks'
import type { Selection } from './formatDraft'

const icons = {
  Issue: CircleDot,
  Session: SquareTerminal,
  Goal: Target,
  Epic: Layers,
  Sprint: CalendarDays,
}

export function WorkCards({ links }: { links: WorkLink[] }) {
  if (!links.length) return null
  return (
    <div className="mt-2 grid w-full max-w-md min-w-0 gap-1.5">
      {links.map((item) => {
        const Icon = icons[item.kind]
        const label = shortCode(item)
        return (
          <div
            key={item.code}
            className="group/link flex min-w-0 items-start rounded-lg border bg-muted/25 hover:bg-muted/55"
            data-work-link={label}
          >
            <button
              type="button"
              onClick={item.open}
              className="flex min-w-0 flex-1 items-start gap-2.5 rounded-lg p-3 pr-0 text-left focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  <span>{item.kind}</span>
                  <span className="font-mono">{label}</span>
                  <span className="ml-auto capitalize">{item.status}</span>
                  <ArrowUpRight className="size-3.5" />
                </span>
                <span className="line-clamp-2 text-sm font-medium wrap-anywhere text-foreground">
                  {item.title}
                </span>
                {item.detail && (
                  <span className="truncate text-xs text-muted-foreground">{item.detail}</span>
                )}
              </span>
            </button>
            <Button
              size="icon-xs"
              variant="ghost"
              className="mx-1 mt-2 shrink-0 text-muted-foreground"
              aria-label={'Copy link to ' + label}
              title="Copy Team link"
              onClick={() => copy(item.link)}
            >
              <Link2 />
            </Button>
          </div>
        )
      })}
    </div>
  )
}

type Picker = { phase: 'closed' } | { phase: 'choosing'; target: Selection; query: string }
export function WorkPicker({
  index,
  selection,
  replace,
}: {
  index: WorkIndex
  selection: () => Selection
  replace: (next: Selection) => void
}) {
  const [state, set] = useState<Picker>({ phase: 'closed' })
  const query = state.phase === 'choosing' ? state.query.toLowerCase().trim() : ''
  const matches =
    state.phase === 'closed'
      ? []
      : Array.from(index.items.values()).filter((item) =>
          [item.kind, item.title, item.code, item.status, item.detail]
            .join(' ')
            .toLowerCase()
            .includes(query),
        )
  if (!index.items.size) return null
  function pick(item: WorkLink) {
    if (state.phase !== 'choosing') return
    const next = insertLink(state.target, selection().body, item, index)
    set({ phase: 'closed' })
    if (next) replace(next)
  }
  return (
    <Popover
      open={state.phase === 'choosing'}
      onOpenChange={(open) =>
        set(open ? { phase: 'choosing', target: selection(), query: '' } : { phase: 'closed' })
      }
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          title="Link work"
          aria-label="Link work"
          onMouseDown={(e) => e.preventDefault()}
        >
          <Link2 />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Link work"
        side="top"
        align="start"
        collisionPadding={10}
        className="w-[min(370px,90vw)] gap-2 p-2"
        onCloseAutoFocus={(event) => {
          if (document.activeElement?.closest('.team-editable')) event.preventDefault()
        }}
      >
        <Input
          aria-label="Find work"
          placeholder="Find an issue, session, goal, epic or sprint…"
          value={state.phase === 'choosing' ? state.query : ''}
          onChange={(e) => {
            if (state.phase === 'choosing') set({ ...state, query: e.target.value })
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (matches[0]) pick(matches[0])
            }
          }}
        />
        <div className="max-h-[min(300px,40vh)] overflow-y-auto">
          {!matches.length && (
            <p className="p-3 text-sm text-muted-foreground">No matches in this project.</p>
          )}
          {matches.map((item) => {
            const Icon = icons[item.kind]
            return (
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-md p-2 text-left hover:bg-accent focus-visible:bg-accent"
                key={item.code}
                onClick={() => pick(item)}
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <span className="grid min-w-0">
                  <span className="truncate text-sm">{item.title}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {item.kind} · {shortCode(item)} · {item.status}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
