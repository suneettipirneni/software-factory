import { useRef, useState } from 'react'
import { ChevronDown, MessagesSquare } from 'lucide-react'
import { Field, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { contextLimit, type GoalSource } from '../../shared/goalSource'

type Props = {
  source: GoalSource
  picker?: {
    options: GoalSource['messages']
    change: (ids: string[]) => void
    excerpt: (range: [number, number]) => void
  }
}
export function ThreadContext({ source, picker }: Props) {
  const text = useRef<HTMLTextAreaElement>(null)
  const ids = source.messages.map((m) => m.id)
  const count = source.messages.reduce((n, m) => n + m.body.length, 0)
  const [expanded, expand] = useState(!!picker)
  return (
    <Collapsible open={expanded} onOpenChange={expand} className="min-w-0 rounded-lg border">
      <CollapsibleTrigger asChild>
        <Button variant="ghost" type="button" size="sm" className="w-full min-w-0 justify-start">
          <MessagesSquare data-icon="inline-start" />
          <span className="truncate">#{source.channel}</span>
          <Badge variant="secondary">
            {ids.length} {ids.length === 1 ? 'message' : 'messages'}
          </Badge>
          <ChevronDown className="ml-auto" data-icon="inline-end" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <FieldSet className="gap-1 px-2 pb-2">
          <FieldLegend className="sr-only">Team context</FieldLegend>
          <div className="max-h-44 overflow-auto" tabIndex={0} aria-label="Thread messages">
            {(picker?.options ?? source.messages).map((m) => {
              const primary = m.id === source.selected
              const checked = ids.includes(m.id)
              const disabled =
                primary || (!checked && (ids.length >= 12 || m.body.length + count > contextLimit))
              return (
                <Field key={m.id} orientation="horizontal" className="items-start gap-2 p-1">
                  {picker && (
                    <Checkbox
                      id={'include-' + m.id}
                      aria-label={'Include message from ' + m.author + ' · ' + m.body.slice(0, 64)}
                      checked={checked}
                      disabled={disabled}
                      onCheckedChange={(on) =>
                        picker.change(on ? [...ids, m.id] : ids.filter((id) => id !== m.id))
                      }
                    />
                  )}
                  <div className="grid min-w-0 gap-1">
                    <FieldLabel
                      htmlFor={picker ? 'include-' + m.id : undefined}
                      className="flex-wrap"
                    >
                      <span className="wrap-anywhere">{m.author}</span>
                      {primary && (
                        <Badge variant="outline">
                          {m.excerptStart !== undefined ? 'Source excerpt' : 'Source'}
                        </Badge>
                      )}
                      <time className="text-xs text-muted-foreground">
                        {new Date(m.created).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </time>
                    </FieldLabel>
                    {picker && primary && m.body.length > contextLimit ? (
                      <>
                        <span className="text-xs">
                          This message exceeds 8,000 characters. Highlight a passage and choose Use
                          selection.
                        </span>
                        <Textarea
                          readOnly
                          aria-label="Choose source excerpt"
                          value={m.body}
                          className="max-h-32"
                          ref={text}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => {
                            const field = text.current
                            if (!field) return
                            // Chromium normalizes CRLF to LF for textarea selections.
                            const originalOffset = (position: number) => {
                              let offset = position
                              for (let i = 0; i < offset; i++)
                                if (m.body[i] === '\r' && m.body[i + 1] === '\n') offset++
                              return offset
                            }
                            picker.excerpt([
                              originalOffset(field.selectionStart),
                              originalOffset(field.selectionEnd),
                            ])
                          }}
                        >
                          Use selection
                        </Button>
                      </>
                    ) : (
                      <span className="whitespace-pre-wrap wrap-anywhere text-xs">{m.body}</span>
                    )}
                  </div>
                </Field>
              )
            })}
          </div>
          {picker && source.messages.some((m) => m.excerptStart !== undefined) && (
            <span
              role="status"
              className="max-h-20 overflow-y-auto text-xs whitespace-pre-wrap wrap-anywhere"
            >
              Selected excerpt ·{' '}
              {source.messages.find((m) => m.id === source.selected)?.body || 'Select text above'}
            </span>
          )}
          {picker && (
            <span className="text-xs text-muted-foreground">
              {count.toLocaleString()} / 8,000 characters · Only checked messages go to each agent.
              Later replies stay in Team.
            </span>
          )}
        </FieldSet>
      </CollapsibleContent>
    </Collapsible>
  )
}
