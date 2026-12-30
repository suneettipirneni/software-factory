import { contextLimit, type GoalSource } from '../../shared/goalSource.ts'
import type { ThreadSelection } from './teamBrief.ts'

type Message = GoalSource['messages'][number]
export type PickerState = {
  source: GoalSource
  editor: { phase: 'idle' } | { phase: 'selecting'; id: string; error?: string }
}
export type PickerEvent =
  | { type: 'edit' | 'cancel' | 'remove' | 'include'; id: string }
  | { type: 'select'; id: string; start: number; end: number }

export function initialPicker(thread: ThreadSelection): PickerState {
  const { options, ...origin } = thread
  const primary = options.find((m) => m.id === thread.selected)
  if (!primary) throw Error('Missing Team message.')
  const required = primary.body.length > contextLimit
  return {
    source: {
      ...origin,
      messages: [required ? { ...primary, excerptStart: 0, body: '' } : primary],
    },
    editor: required ? { phase: 'selecting', id: primary.id } : { phase: 'idle' },
  }
}

// Textareas normalize CRLF. Goals store offsets into the exact journal string.
function offset(body: string, position: number) {
  let i = 0
  for (let j = 0; j < position && i < body.length; j++) {
    if (body[i] === '\r' && body[i + 1] === '\n') i++
    i++
  }
  return i
}
function splitPair(body: string, i: number) {
  return (
    i > 0 &&
    i < body.length &&
    /[\ud800-\udbff]/.test(body[i - 1]) &&
    /[\udc00-\udfff]/.test(body[i])
  )
}
export function pickMessage(
  thread: ThreadSelection,
  state: PickerState,
  event: PickerEvent,
): PickerState {
  const { source, editor } = state
  const { id } = event
  const matches = thread.options.filter((m) => m.id === id)
  if (
    matches.length !== 1 ||
    source.root !== thread.root ||
    source.selected !== thread.selected ||
    source.channel !== thread.channel
  )
    return state
  const original = matches[0]
  const rest = source.messages.filter((m) => m.id !== id)
  const chosen = rest.length !== source.messages.length
  const required = id === source.selected
  if (editor.phase === 'selecting' && editor.id !== id) return state
  if (event.type === 'edit') {
    if (editor.phase !== 'idle' || (!chosen && rest.length >= 12)) return state
    return { source, editor: { phase: 'selecting', id } }
  }
  if (event.type === 'cancel') {
    if (
      editor.phase !== 'selecting' ||
      (required && !source.messages.find((m) => m.id === id)?.body)
    )
      return state
    return { source, editor: { phase: 'idle' } }
  }
  if (event.type === 'remove') {
    if (!chosen || required || editor.phase !== 'idle') return state
    return { source: { ...source, messages: rest }, editor: { phase: 'idle' } }
  }
  const available = contextLimit - rest.reduce((sum, m) => sum + m.body.length, 0)
  let message: Message = original
  if (event.type === 'select') {
    if (editor.phase !== 'selecting') return state
    const reject = (error: string): PickerState => ({
      source,
      editor: { phase: 'selecting', id, error },
    })
    if (
      !Number.isSafeInteger(event.start) ||
      !Number.isSafeInteger(event.end) ||
      event.start < 0 ||
      event.end > original.body.replaceAll('\r\n', '\n').length ||
      event.start >= event.end
    )
      return reject('Highlight a passage first.')
    const start = offset(original.body, event.start),
      end = offset(original.body, event.end)
    const body = original.body.slice(start, end)
    if (!body.trim() || splitPair(original.body, start) || splitPair(original.body, end))
      return reject('Choose a passage with complete characters.')
    if (body.length > available)
      return reject(
        'Select up to ' + available.toLocaleString() + ' characters or shorten another message.',
      )
    message = { ...original, body, excerptStart: start }
  } else if (editor.phase !== 'idle' || message.body.length > available) return state
  if (rest.length >= 12) return state
  const selected = new Map([...rest, message].map((m) => [m.id, m]))
  const messages = thread.options.flatMap((m) => selected.get(m.id) ?? [])
  return { source: { ...source, messages }, editor: { phase: 'idle' } }
}

export type GoalField = 'instructions' | 'checks'
export function appendPassage(field: GoalField, current: string, text: string) {
  const check = field === 'checks'
  const value = check ? text.trim().replace(/\s+/g, ' ') : text.trim()
  const lines = current
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  if (!value) return { phase: 'rejected' as const, error: 'Select a passage first.' }
  if (check && (value.length > 500 || lines.length >= 12))
    return {
      phase: 'rejected' as const,
      error:
        'Use up to 12 criteria of 500 characters each. Choose a shorter excerpt or edit the criteria.',
    }
  if (check ? lines.includes(value) : current.includes(value))
    return { phase: 'rejected' as const, error: 'Already in this field.' }
  const next = current ? current + (check ? '\n' : '\n\n') + value : value
  if (next.length > (check ? 5000 : 16000))
    return { phase: 'rejected' as const, error: 'This field is full. Choose a shorter excerpt.' }
  return { phase: 'ready' as const, value: next }
}

// A receipt belongs to one excerpt and field revision. Manual edits or
// changing the selection retire it so Undo never overwrites newer input.
type Receipt =
  | { phase: 'idle' }
  | { phase: 'added'; id: string; field: GoalField; previous: string }
  | { phase: 'rejected'; id: string; error: string }

export type PassageFields = {
  fields: Record<GoalField, string>
  receipt: Receipt
}
type PassageEvent =
  | { type: 'append'; id: string; field: GoalField; body: string }
  | { type: 'edit'; field: GoalField; value: string }
  | { type: 'selection' }
  | { type: 'undo'; receipt: Receipt }

export function passageTransition(state: PassageFields, event: PassageEvent): PassageFields {
  const { fields, receipt } = state
  const idle = { phase: 'idle' } as const
  switch (event.type) {
    case 'selection':
      return receipt.phase === 'idle' ? state : { fields, receipt: idle }
    case 'edit':
      return { fields: { ...fields, [event.field]: event.value }, receipt: idle }
    case 'undo':
      if (receipt !== event.receipt || receipt.phase !== 'added') return state
      return { fields: { ...fields, [receipt.field]: receipt.previous }, receipt: idle }
    case 'append': {
      const { id, field, body } = event
      const previous = fields[field]
      const result = appendPassage(field, previous, body)
      if (result.phase === 'rejected') return { fields, receipt: { ...result, id } }
      return {
        fields: { ...fields, [field]: result.value },
        receipt: { phase: 'added', field, id, previous },
      }
    }
  }
}
