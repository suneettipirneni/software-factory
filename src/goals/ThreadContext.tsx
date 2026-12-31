import { useRef, useState, useLayoutEffect } from 'react'
import { ChevronDown, MessagesSquare, Scissors, ListChecks, TextQuote } from 'lucide-react'
import { FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { contextLimit, type GoalSource } from '../../shared/goalSource'
import type { PassageFields, GoalField, PickerEvent, PickerState } from './threadPicker'

type Props = {
  collapsed?: boolean
  source: GoalSource
  picker?: {
    options: GoalSource['messages']
    editor: PickerState['editor']
    pick: (event: PickerEvent) => void
    receipt: PassageFields['receipt']
    undo: () => void
    copy: (field: GoalField, id: string) => void
  }
}
export function ThreadContext({ source, picker, collapsed }: Props) {
  const text = useRef<HTMLTextAreaElement>(null)
  const count = source.messages.reduce((n, m) => n + m.body.length, 0)
  const [expanded, expand] = useState(!!picker && !collapsed)
  const editing = picker?.editor.phase === 'selecting' ? picker.editor : undefined
  useLayoutEffect(() => {
    if (!expanded || !editing) return
    const field = text.current
    if (!field) return
    const previous = source.messages.find((row) => row.id === editing.id)
    field.focus()
    if (previous?.excerptStart !== undefined && previous.body) {
      const original = picker?.options.find((row) => row.id === editing.id)?.body
      if (original) {
        const offset = original.slice(0, previous.excerptStart).replaceAll('\r\n', '\n').length
        field.setSelectionRange(offset, offset + previous.body.replaceAll('\r\n', '\n').length)
      }
    }
  }, [expanded, editing?.id])
  const total = source.messages.length
  return (
    <Collapsible
      open={expanded}
      onOpenChange={expand}
      disabled={!!editing}
      className="min-w-0 rounded-lg border"
    >
      <CollapsibleTrigger asChild>
        <Button variant="ghost" type="button" size="sm" className="w-full min-w-0 justify-start">
          <MessagesSquare data-icon="inline-start" />
          <span className="truncate">#{source.channel}</span>
          <Badge variant="secondary">
            {total} {total === 1 ? 'message' : 'messages'}
          </Badge>
          {collapsed && (
            <span className="truncate text-xs text-muted-foreground">
              {source.messages.find((m) => m.id === source.selected)?.author}
            </span>
          )}
          {picker && (
            <span className="ml-auto font-mono text-[11px] text-muted-foreground">
              {count.toLocaleString()} / 8,000
            </span>
          )}
          <ChevronDown className={picker ? '' : 'ml-auto'} data-icon="inline-end" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <FieldSet className="gap-1 px-2 pb-2">
          <FieldLegend className="sr-only">Team context</FieldLegend>
          <div
            className="scroll-fade-y max-h-64 divide-y overflow-auto"
            tabIndex={0}
            aria-label="Thread messages"
          >
            {(picker?.options ?? source.messages).map((m) => {
              const primary = m.id === source.selected
              const saved = source.messages.find((row) => row.id === m.id)
              const partial = saved?.excerptStart !== undefined
              const choosing = editing?.id === m.id
              const available = contextLimit - count + (saved?.body.length ?? 0)
              const fits = m.body.length <= available
              const full = !saved && total >= 12
              const id = m.id
              return (
                <div key={id} className="flex min-w-0 items-start gap-2 px-1 py-2">
                  {picker && (
                    <Checkbox
                      id={'include-' + id}
                      className="mt-0.5"
                      aria-label={'Include message from ' + m.author + ' · ' + m.body.slice(0, 64)}
                      checked={!!saved}
                      disabled={!!editing || primary || full || (!saved && !fits)}
                      onCheckedChange={(on) => picker.pick({ type: on ? 'include' : 'remove', id })}
                    />
                  )}
                  <div className="grid min-w-0 flex-1 gap-1">
                    <FieldLabel
                      htmlFor={picker ? 'include-' + id : undefined}
                      className="flex-wrap gap-2"
                    >
                      <span className="wrap-anywhere">{m.author}</span>
                      {(primary || partial) && (
                        <Badge variant="outline">
                          {partial ? (primary ? 'Source excerpt' : 'Excerpt') : 'Source'}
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
                    {picker && choosing ? (
                      <>
                        <span className="text-xs text-muted-foreground">
                          Highlight a passage of up to {available.toLocaleString()} characters and
                          choose Use selection.
                        </span>
                        <Textarea
                          readOnly
                          aria-label={
                            primary ? 'Choose source excerpt' : 'Choose excerpt from ' + m.author
                          }
                          value={m.body}
                          className="max-h-28 font-sans text-xs"
                          ref={text}
                        />
                        <div className="flex flex-wrap items-center gap-1">
                          <Button
                            type="button"
                            size="xs"
                            onClick={() => {
                              const field = text.current
                              if (field)
                                picker.pick({
                                  type: 'select',
                                  id,
                                  start: field.selectionStart,
                                  end: field.selectionEnd,
                                })
                            }}
                          >
                            Use selection
                          </Button>
                          {(!primary || saved?.body) && (
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              onClick={() => picker.pick({ type: 'cancel', id })}
                            >
                              Cancel
                            </Button>
                          )}
                        </div>
                        {editing.error && (
                          <span role="alert" className="text-xs text-destructive">
                            {editing.error}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <span
                          role={partial && picker ? 'status' : undefined}
                          className="max-h-28 overflow-auto text-xs whitespace-pre-wrap wrap-anywhere"
                        >
                          {partial && picker && <strong>Selected excerpt · </strong>}
                          {saved?.body ?? m.body}
                        </span>
                        {picker && (
                          <div className="flex flex-wrap items-center gap-1">
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              disabled={!!editing || full || !available}
                              onClick={() => picker.pick({ type: 'edit', id })}
                            >
                              <Scissors />
                              {partial ? 'Edit excerpt' : 'Choose excerpt'}
                            </Button>
                            {partial && fits && (
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                disabled={!!editing}
                                onClick={() => picker.pick({ type: 'include', id })}
                              >
                                Use full message
                              </Button>
                            )}
                            {saved && (
                              <>
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="secondary"
                                  disabled={!!editing}
                                  onClick={() => picker.copy('instructions', id)}
                                >
                                  <TextQuote />
                                  Add to result
                                </Button>
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="secondary"
                                  disabled={!!editing}
                                  onClick={() => picker.copy('checks', id)}
                                >
                                  <ListChecks />
                                  Add criterion
                                </Button>
                              </>
                            )}
                          </div>
                        )}
                        {picker &&
                          picker.receipt.phase !== 'idle' &&
                          picker.receipt.id === id &&
                          (picker.receipt.phase === 'rejected' ? (
                            <p role="alert" className="text-xs text-amber-300">
                              {picker.receipt.error}
                            </p>
                          ) : (
                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                              <span role="status">
                                {picker.receipt.field === 'checks'
                                  ? 'Added to success criteria'
                                  : 'Added to desired result'}
                              </span>
                              <Button type="button" size="xs" variant="link" onClick={picker.undo}>
                                Undo
                              </Button>
                            </div>
                          ))}
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          {picker && (
            <span className="text-xs text-muted-foreground">
              Checked context goes to each agent. Text copied into the fields below stays there if
              you uncheck a message.
            </span>
          )}
        </FieldSet>
      </CollapsibleContent>
    </Collapsible>
  )
}
