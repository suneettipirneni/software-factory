import { useState } from 'react'
import { Smile } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Selection } from './formatDraft'

const choices = [
  ['👍', 'Thumbs up'],
  ['🙌', 'Celebration'],
  ['👏', 'Applause'],
  ['🙏', 'Thanks'],
  ['❤️', 'Heart'],
  ['😊', 'Smile'],
  ['👀', 'Looking'],
  ['🤔', 'Thinking'],
  ['😂', 'Laugh'],
  ['😅', 'Relief'],
  ['👋', 'Wave'],
  ['💯', 'Hundred'],
  ['✅', 'Done'],
  ['🚀', 'Launch'],
  ['🔥', 'Fire'],
  ['🐛', 'Bug'],
  ['🔎', 'Investigate'],
  ['⚠️', 'Warning'],
  ['🎯', 'Target'],
  ['💡', 'Idea'],
  ['🎉', 'Party'],
  ['✨', 'Sparkles'],
  ['🛠️', 'Tools'],
  ['⏳', 'In progress'],
]
type Picker = { phase: 'closed' } | { phase: 'choosing'; target: Selection }

export function EmojiPicker({
  selection,
  replace,
}: {
  selection: () => Selection
  replace: (next: Selection) => void
}) {
  const [state, set] = useState<Picker>({ phase: 'closed' })
  return (
    <Popover
      open={state.phase === 'choosing'}
      onOpenChange={(open) =>
        set(open ? { phase: 'choosing', target: selection() } : { phase: 'closed' })
      }
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          title="Insert emoji"
          aria-label="Insert emoji"
          onMouseDown={(event) => event.preventDefault()}
        >
          <Smile />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        aria-label="Emoji"
        className="grid w-fit grid-cols-6 gap-1 p-2"
        onCloseAutoFocus={(event) => {
          if (document.activeElement?.closest('.team-editable')) event.preventDefault()
        }}
      >
        {choices.map(([symbol, name]) => (
          <Button
            key={symbol}
            variant="ghost"
            size="icon-sm"
            aria-label={name}
            title={name}
            onClick={() => {
              if (state.phase !== 'choosing') return
              set({ phase: 'closed' })
              const { body, start, end } = state.target
              if (selection().body !== body) return
              const caret = start + symbol.length
              replace({
                body: body.slice(0, start) + symbol + body.slice(end),
                start: caret,
                end: caret,
              })
            }}
          >
            {symbol}
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  )
}
