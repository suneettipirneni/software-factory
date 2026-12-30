import { useRef, useState, type RefObject } from 'react'
import { History, CornerDownRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandInput,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandEmpty,
} from '@/components/ui/command'
import { answerFilter, answerPicker, type Answer, type AnswerPicker } from './answerPicker'
import { Portrait } from '../workspace/Crew'
import { MessageTime } from './MessageTime'
import { InlineExcerpt } from './InlineExcerpt'
import type { Update } from './feed'

export function RecentAnswers({
  rows,
  trigger,
  open,
  compact,
}: {
  rows: Answer[]
  trigger: RefObject<HTMLButtonElement | null>
  open: (row: Update) => void
  compact: boolean
}) {
  const [state, set] = useState<AnswerPicker>({ phase: 'closed' })
  const choosing = state.phase === 'choosing' || state.phase === 'stale'
  const jumping = useRef(false)
  if (!rows.length && !choosing) return null
  return (
    <Popover
      open={choosing}
      onOpenChange={(show) => {
        if (show) jumping.current = false
        set(answerPicker(state, show ? { type: 'open', rows } : { type: 'dismiss' }))
      }}
    >
      <PopoverTrigger asChild>
        <Button
          ref={trigger}
          variant="ghost"
          size={compact ? 'icon-sm' : 'sm'}
          aria-label="Recent answers"
          aria-keyshortcuts="Alt+ArrowUp"
          title="Recent answers (Alt + ↑)"
        >
          <History />
          {!compact && 'Recent answers'}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        className="w-[min(27rem,calc(100vw-16px))] gap-1 p-1"
        aria-label="Recent answers"
        onCloseAutoFocus={(e) => {
          if (jumping.current) e.preventDefault()
        }}
      >
        <PopoverTitle className="sr-only">Recent answers</PopoverTitle>
        {state.phase === 'stale' ? (
          <p role="alert" className="p-3 text-sm">
            This exchange changed. Reopen recent answers to refresh.
          </p>
        ) : (
          state.phase === 'choosing' && (
            <Command label="Recent answers" filter={answerFilter}>
              <CommandInput
                placeholder="Find a question, agent or answer…"
                aria-label="Search recent answers"
              />
              <CommandList className="scroll-fade-y">
                <CommandEmpty>No matching answers</CommandEmpty>
                <CommandGroup heading="Continue in thread">
                  {state.rows.map((row) => {
                    const { question, answer } = row
                    return (
                      <CommandItem
                        key={answer.id}
                        value={answer.id}
                        keywords={[answer.author, question.body, answer.body]}
                        onSelect={() => {
                          if (jumping.current) return
                          const next = answerPicker(state, { type: 'choose', row, current: rows })
                          set(next)
                          if (next.phase === 'opening') {
                            jumping.current = true
                            open(next.selected.answer)
                          }
                        }}
                      >
                        <span className="size-7 shrink-0 self-start overflow-hidden rounded-md bg-muted [&_img]:size-full">
                          <Portrait name={answer.author} />
                        </span>
                        <div className="grid min-w-0 flex-1 gap-0.5">
                          <span className="flex items-center gap-2 text-xs text-muted-foreground">
                            <strong className="mr-auto truncate text-foreground">
                              {answer.author}
                            </strong>
                            <MessageTime timestamp={new Date(answer.created)} />
                          </span>
                          <span className="truncate">
                            <InlineExcerpt text={question.body.slice(0, 200)} />
                          </span>
                          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <CornerDownRight />
                            <span className="truncate">
                              <InlineExcerpt text={answer.body.slice(0, 200)} />
                            </span>
                          </span>
                        </div>
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              </CommandList>
            </Command>
          )
        )}
      </PopoverContent>
    </Popover>
  )
}
