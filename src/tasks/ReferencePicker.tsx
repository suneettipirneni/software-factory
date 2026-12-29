import { useId, useReducer, useRef } from 'react'
import { ChevronDown, Search, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FieldLegend, FieldSet } from '@/components/ui/field'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group'
import { Label } from '@/components/ui/label'
import { visibleTo } from '../../shared/libraryScope'
import type { RecordItem } from '../workspace/library'
import { searchReferences } from '../workspace/referenceSearch'
import './referencePicker.css'

type Props = {
  notes: RecordItem[]
  repo: string
  brief: string
  selected: string[]
  onChange: (ids: string[]) => void
}
type View = { phase: 'all' | 'selected' } | { phase: 'search'; query: string }
type Action = { type: 'all' | 'selected' } | { type: 'search'; query: string }
type Hit = ReturnType<typeof searchReferences>[number]

function navigate(view: View, action: Action): View {
  if (action.type === 'search')
    return action.query.trim() ? { phase: 'search', query: action.query } : { phase: 'all' }
  return action.type === view.phase ? view : { phase: action.type }
}

function availableNotes(notes: RecordItem[], repo: string) {
  // An ID must resolve to exactly one nonempty note in this checkout.
  const byId = new Map<string, RecordItem | undefined>()
  for (const note of notes) {
    if (note.kind !== 'Knowledge' || !visibleTo(note, repo)) continue
    byId.set(note.id, byId.has(note.id) || !note.body.trim() ? undefined : note)
  }
  return Array.from(byId.values()).filter((note) => note !== undefined)
}

function results(
  available: RecordItem[],
  repo: string,
  brief: string,
  view: View,
  ids: Set<string>,
) {
  const plain = (note: RecordItem): Hit => ({ note, matches: [], excerpt: '' })
  if (view.phase === 'selected') return available.filter((note) => ids.has(note.id)).map(plain)
  if (view.phase === 'search') return searchReferences(available, repo, view.query)
  // Suggestions reorder the full list. Only a checkbox can add a reference.
  const hits = searchReferences(available, repo, brief)
  const ranked = new Set(hits.map(({ note }) => note.id))
  return [...hits, ...available.filter((note) => !ranked.has(note.id)).map(plain)]
}

function resultStatus(view: View, count: number, selected: number) {
  if (count) return count + ' shown · ' + selected + ' selected'
  if (view.phase === 'search') return 'No matching references. Try another keyword.'
  if (view.phase === 'selected')
    return selected ? 'No selected references are available.' : 'No references selected.'
  return 'No references available in this project.'
}

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function ReferenceRow({
  hit: { note, matches, excerpt },
  suggested,
  checked,
  toggle,
}: {
  hit: Hit
  suggested: boolean
  checked: boolean
  toggle: (checked: boolean) => void
}) {
  const id = useId()
  const scope = note.repo || 'All projects'
  const version = (note.history?.length ?? 0) + 1
  const saved = note.savedAt === undefined ? undefined : new Date(note.savedAt)
  return (
    <Collapsible className="reference-row" data-selected={checked}>
      <div className="reference-summary">
        <Checkbox
          id={id}
          aria-label={note.name}
          aria-describedby={id + '-source'}
          checked={checked}
          onCheckedChange={(next) => {
            if (next !== 'indeterminate' && next !== checked) toggle(next)
          }}
        />
        <div className="min-w-0">
          <div className="reference-name">
            <Label htmlFor={id} title={note.name}>
              <span className="truncate">{note.name}</span>
            </Label>
            {suggested && <Badge variant="secondary">Suggested</Badge>}
          </div>
          <div className="reference-source" id={id + '-source'}>
            <span className="truncate" title={scope}>
              {scope}
            </span>
            <span>v{version}</span>
            {saved && Number.isFinite(saved.getTime()) ? (
              <time dateTime={saved.toISOString()}>{date.format(saved)}</time>
            ) : (
              <span>Undated</span>
            )}
          </div>
          {excerpt && <p className="reference-excerpt truncate">{excerpt}</p>}
        </div>
        <CollapsibleTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            title="Preview reference"
            aria-label={'Preview ' + note.name}
          >
            <ChevronDown />
          </Button>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <div
          className="reference-preview"
          role="region"
          aria-label={note.name + ' preview'}
          tabIndex={0}
        >
          <strong>{note.name}</strong>
          <small>
            {scope} · v{version}
            {note.restoredFrom && ' · Restored from v' + note.restoredFrom}
          </small>
          {!!matches.length && <small>Matched {matches.join(' · ')}</small>}
          <p>{note.body}</p>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function ReferencePicker(props: Props) {
  return <Picker key={props.repo} {...props} />
}

function Picker({ notes, repo, brief, selected, onChange }: Props) {
  const [view, send] = useReducer(navigate, { phase: 'all' })
  const input = useRef<HTMLInputElement>(null)
  const available = availableNotes(notes, repo)
  const ids = new Set(selected)
  const known = new Set(available.map((note) => note.id))
  const missing = Array.from(ids).filter((id) => !known.has(id))
  const rows = results(available, repo, brief, view, ids)
  const remove = (id: string) => onChange(selected.filter((other) => other !== id))
  const query = view.phase === 'search' ? view.query : ''
  return (
    <FieldSet className="reference-picker">
      <FieldLegend>Knowledge</FieldLegend>
      <div className="reference-toolbar">
        <InputGroup>
          <InputGroupInput
            ref={input}
            type="search"
            aria-label="Search references"
            placeholder="Search references"
            value={query}
            onChange={(e) => send({ type: 'search', query: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault()
            }}
          />
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          {query && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                aria-label="Clear reference search"
                onClick={() => {
                  send({ type: 'all' })
                  input.current?.focus()
                }}
              >
                <X />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-pressed={view.phase === 'all'}
          onClick={() => send({ type: 'all' })}
        >
          All {available.length}
          <span className="sr-only">{available.length === 1 ? ' reference' : ' references'}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-pressed={view.phase === 'selected'}
          onClick={() => send({ type: 'selected' })}
        >
          Selected {ids.size}
          <span className="sr-only">{ids.size === 1 ? ' reference' : ' references'}</span>
        </Button>
      </div>
      {missing.length > 0 && (
        <div className="reference-missing">
          {missing.map((id) => (
            <div key={id}>
              <span className="truncate" title={id}>
                Unavailable · {id}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-label={'Remove unavailable reference ' + id}
                onClick={() => remove(id)}
              >
                <X />
                Remove
              </Button>
            </div>
          ))}
        </div>
      )}
      <div role="status" className={rows.length ? 'sr-only' : 'reference-empty'}>
        {resultStatus(view, rows.length, ids.size)}
      </div>
      {!!rows.length && (
        <div className="reference-list" key={view.phase}>
          {rows.map((hit) => (
            <ReferenceRow
              key={hit.note.id}
              hit={hit}
              suggested={view.phase === 'all' && hit.matches.length > 0}
              checked={ids.has(hit.note.id)}
              toggle={(checked) =>
                checked ? onChange([...selected, hit.note.id]) : remove(hit.note.id)
              }
            />
          ))}
        </div>
      )}
    </FieldSet>
  )
}
