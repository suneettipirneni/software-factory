import { useEffect, useReducer, useRef, type KeyboardEvent } from 'react'
import { CaseSensitive, FileCode2, Folder, SearchCode, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogClose,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group'
import { Kbd } from '@/components/ui/kbd'
import { Spinner } from '@/components/ui/spinner'
import { request } from './storage'
import { initialSearch, searchFlow } from './codebaseSearchFlow'
import type { SearchResult } from '../../shared/codebase'
import './sourceSearch.css'

type OpenMatch = (ref: string, revision: string) => void

function summaryText(lines: number, files: number, scanned: number, partial: boolean) {
  if (lines) {
    const matches = lines === 1 ? '1 line' : lines + ' lines'
    return matches + ' in ' + (files === 1 ? '1 file' : files + ' files')
  }
  if (partial) return scanned ? 'No matches in scanned files' : 'No files scanned'
  return scanned ? 'No matching lines' : 'No files match this path'
}

function Results({ result, open }: { result: SearchResult; open: OpenMatch }) {
  const { groups, scanned, candidates, reasons } = result
  const lines = groups.reduce((sum, file) => sum + file.hits.length, 0)
  const partial = reasons.length > 0 || scanned < candidates

  return (
    <>
      <div className="search-summary" role="status">
        <div>
          <strong>{summaryText(lines, groups.length, scanned, partial)}</strong>
          <span>
            {scanned}/{candidates} scanned
          </span>
        </div>
        {partial && (
          <div className="search-warning">
            <TriangleAlert />
            <span>
              <strong>Partial results</strong> · {reasons.join(' ')}
            </span>
          </div>
        )}
        {!lines && !partial && (
          <p>
            {candidates
              ? 'Try a different term or check the case setting.'
              : 'Clear or shorten the path filter.'}
          </p>
        )}
      </div>
      {!!lines && (
        <div className="search-results">
          {groups.map((group, groupIndex) => (
            <section key={group.id}>
              <h3 title={group.path}>
                <FileCode2 />
                <span className="source-location truncate">
                  <bdi dir="ltr">{group.path}</bdi>
                </span>
                <small>{group.hits.length}</small>
              </h3>
              {group.hits.map((hit, index) => (
                <DialogClose asChild key={hit.line}>
                  <Button
                    aria-label={'Open ' + group.path + ' line ' + hit.line}
                    aria-describedby={'match-' + groupIndex + '-' + hit.line}
                    tabIndex={groupIndex === 0 && index === 0 ? 0 : -1}
                    variant="ghost"
                    size="sm"
                    onClick={() => open(group.path + '#L' + hit.line, group.revision)}
                  >
                    <span>{hit.line}</span>
                    <span id={'match-' + groupIndex + '-' + hit.line}>
                      {hit.before}
                      <mark>{hit.match}</mark>
                      {hit.after}
                    </span>
                  </Button>
                </DialogClose>
              ))}
            </section>
          ))}
        </div>
      )}
    </>
  )
}

// Use the buttons' native focus for keyboard selection. Editable fields keep
// their usual Home/End shortcuts, and Tab can leave even a 150-line list.
function navigate(event: KeyboardEvent<HTMLDivElement>) {
  if (
    !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.nativeEvent.isComposing
  )
    return
  const field = event.target instanceof HTMLInputElement
  const list = event.currentTarget.querySelector('.search-results')
  if (!list || (!field && !list.contains(event.target as Node))) return
  const hits = Array.from(list.querySelectorAll('button'))
  const current = hits.indexOf(event.target as HTMLButtonElement)
  let index: number
  if (event.key === 'ArrowDown') index = Math.min(current + 1, hits.length - 1)
  else if (event.key === 'ArrowUp') index = field ? hits.length - 1 : current - 1
  else if (!field && event.key === 'Home') index = 0
  else if (!field && event.key === 'End') index = hits.length - 1
  else return
  event.preventDefault()
  if (index < 0) event.currentTarget.querySelector('input')?.focus()
  else {
    hits[index].focus({ preventScroll: true })
    hits[index].scrollIntoView({ block: 'nearest' })
  }
}

export function SourceSearch({ open }: { open: OpenMatch }) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [state, send] = useReducer(searchFlow, initialSearch)
  const { text, path, matchCase } = state.options
  const searching = state.phase === 'searching'
  useEffect(() => {
    function shortcut(event: globalThis.KeyboardEvent) {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === 'f' &&
        !event.defaultPrevented &&
        !event.repeat &&
        !document.querySelector('[role="dialog"]')
      ) {
        event.preventDefault()
        trigger.current?.click()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
  useEffect(() => {
    if (state.phase !== 'searching') return
    let active = true
    request<SearchResult>('source', { search: state.options }).then(
      (result) => {
        if (active) send({ type: 'received', request: state, result })
      },
      (error) => {
        if (active) send({ type: 'failed', request: state, message: error.message })
      },
    )
    return () => {
      active = false
    }
  }, [state])
  return (
    <Dialog onOpenChange={(visible) => !visible && send({ type: 'cancel' })}>
      <DialogTrigger asChild>
        <Button
          ref={trigger}
          title="Search code"
          aria-label="Search code"
          aria-keyshortcuts="Meta+Shift+f Control+Shift+f"
          variant="outline"
          size="sm"
        >
          <SearchCode />
          <span className="search-code-label">Search code</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="source-search" onKeyDown={navigate}>
        <DialogHeader>
          <DialogTitle>Search code</DialogTitle>
          <DialogDescription>
            Find literal text in indexed files. Open a line to preview it.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (!(document.activeElement instanceof HTMLInputElement))
              event.currentTarget.querySelector('input')?.focus()
            send({ type: 'submit' })
          }}
        >
          <InputGroup>
            <InputGroupInput
              autoFocus
              aria-label="Search text"
              placeholder="Text in files…"
              autoComplete="off"
              spellCheck={false}
              value={text}
              maxLength={160}
              onChange={(e) => send({ type: 'edit', change: { text: e.target.value } })}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                aria-pressed={matchCase}
                title="Match case"
                aria-label="Match case"
                size="icon-xs"
                onClick={() => send({ type: 'edit', change: { matchCase: !matchCase } })}
              >
                <CaseSensitive />
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
          <Button disabled={searching || !text.trim()} size="sm">
            {searching ? (
              <>
                <Spinner aria-hidden="true" />
                <span className="sr-only">Searching…</span>
              </>
            ) : state.phase === 'failed' ? (
              'Retry'
            ) : (
              'Search'
            )}
          </Button>
          <InputGroup className="col-span-full">
            <InputGroupAddon>
              <Folder />
            </InputGroupAddon>
            <InputGroupInput
              aria-label="Path contains"
              placeholder="Path contains (optional)"
              spellCheck={false}
              autoComplete="off"
              maxLength={400}
              value={path}
              onChange={(e) => send({ type: 'edit', change: { path: e.target.value } })}
            />
          </InputGroup>
        </form>
        {searching && (
          <span className="sr-only" role="status">
            Searching indexed files…
          </span>
        )}
        {state.phase === 'failed' && (
          <p role="alert" className="text-sm text-destructive">
            {state.message}
          </p>
        )}
        {state.phase === 'results' && <Results result={state.result} open={open} />}
        <div className="search-keys">
          {state.phase === 'results' && state.result.groups.length > 0 ? (
            <>
              <Kbd>↑ ↓</Kbd> Navigate <Kbd>Enter</Kbd> Open
            </>
          ) : (
            <>
              <Kbd>Enter</Kbd> Search
            </>
          )}
          <Kbd>Esc</Kbd> Close
        </div>
      </DialogContent>
    </Dialog>
  )
}
