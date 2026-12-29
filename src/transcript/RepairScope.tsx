import { useId, type Ref } from 'react'
import { ChevronRight, Eye, Plus, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Label } from '@/components/ui/label'
import type { RepairReview } from '../../shared/repairChanges'
import './repairScope.css'

type Props = {
  summaryRef: Ref<HTMLButtonElement>
  data: RepairReview
  selected: string[]
  acknowledged: boolean
  disabled: boolean
  readOnly?: boolean
  requireReview?: boolean
  onSelect: (ids: string[]) => void
  onAcknowledge: (value: boolean) => void
  refresh: () => void
  inspect: (path: string) => void
}

const limit = 10
const scopeNote = 'Counts exclude ignored new files and edits inside submodules.'
type FileState = 'available' | 'at-limit' | 'requested' | 'included'

function fileState(
  file: RepairReview['untracked'][number],
  selected: string[],
  data: RepairReview,
): FileState {
  if (!selected.includes(file.id)) return selected.length >= limit ? 'at-limit' : 'available'
  // An intent to include a file does not make a previous preview inspectable.
  return data.additions.some((item) => item.id === file.id && item.path === file.path)
    ? 'included'
    : 'requested'
}

function FilePath({ path }: { path: string }) {
  return (
    <span className="repair-scope-path" title={path}>
      <bdi dir="ltr">{path}</bdi>
    </span>
  )
}

export function RepairScope({
  summaryRef,
  data,
  selected,
  acknowledged,
  disabled,
  onSelect,
  onAcknowledge,
  refresh,
  inspect,
  readOnly = false,
  requireReview = false,
}: Props) {
  const id = useId()
  const mode = readOnly ? 'recorded' : requireReview ? 'unconfirmed' : 'review'
  const tracked = data.files.length
  const excluded = data.omitted + data.hidden + data.untracked.length - selected.length
  const summary =
    'Current checkout · ' + tracked + (tracked === 1 ? ' tracked file' : ' tracked files')
  const total = data.untracked.length
  const status = disabled ? 'selected' : readOnly ? 'previewed' : 'included'
  const extra = total
    ? selected.length + '/' + total + (total === 1 ? ' new file ' : ' new files ') + status
    : ''
  const label = [summary, extra].filter(Boolean).join(' ') + ' · Review checkout files'
  const actions = readOnly
    ? { add: 'Preview', remove: 'Hide preview' }
    : { add: 'Include', remove: 'Remove' }

  return (
    <Collapsible className="repair-review-scope" data-mode={mode}>
      <div className="repair-scope-head">
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" type="button" ref={summaryRef} aria-label={label}>
            <ChevronRight aria-hidden />
            <span>{summary}</span> {extra && <small>{extra}</small>}
          </Button>
        </CollapsibleTrigger>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Refresh repair changes"
          title="Refresh repair changes"
          aria-disabled={disabled}
          onClick={() => {
            if (!disabled) refresh()
          }}
        >
          <RefreshCw aria-hidden />
        </Button>
      </div>
      <CollapsibleContent>
        <div className="repair-scope-list" role="region" aria-label="Repair files" tabIndex={0}>
          {data.untracked.length > 0 && (
            <>
              <div className="repair-scope-hint" id={id + '-preview'}>
                {readOnly
                  ? 'Preview up to 10 live files. The saved approval stays unchanged.'
                  : 'Preview and include up to 10 new files for approval. Removing a patch leaves the file on disk.'}
                {selected.length >= limit && ' Limit reached. Deselect a file to choose another.'}
              </div>
              <ul aria-label="New files">
                {data.untracked.map((file) => {
                  const state = fileState(file, selected, data)
                  const chosen = state === 'included' || state === 'requested'
                  const action = chosen ? actions.remove : actions.add
                  return (
                    <li key={file.id} data-preview={state}>
                      <FilePath path={file.path} />
                      {state === 'included' && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="repair-inspect-new"
                          aria-label={'Inspect ' + file.path}
                          title={'Inspect ' + file.path}
                          disabled={disabled}
                          onClick={() => inspect(file.path)}
                        >
                          <Eye aria-hidden /> <span>Inspect</span>
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant={chosen ? 'ghost' : 'outline'}
                        size="xs"
                        aria-label={action + ' ' + file.path}
                        aria-describedby={id + '-preview'}
                        disabled={state === 'at-limit'}
                        aria-disabled={disabled || state === 'at-limit'}
                        onClick={() => {
                          if (disabled || state === 'at-limit') return
                          onSelect(
                            chosen
                              ? selected.filter((item) => item !== file.id)
                              : [...selected, file.id],
                          )
                        }}
                      >
                        {!chosen && (readOnly ? <Eye aria-hidden /> : <Plus aria-hidden />)}
                        {action}
                      </Button>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
          {tracked > 0 && (
            <ul aria-label="Tracked files">
              {data.files.map(({ path }) => (
                <li key={path}>
                  <FilePath path={path} />
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={'Inspect ' + path}
                    disabled={disabled}
                    onClick={() => inspect(path)}
                  >
                    <Eye aria-hidden /> Inspect
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="repair-scope-hint">
            {data.omitted > 0 && <span>{data.omitted} tracked omitted · </span>}
            {data.hidden > 0 && (
              <span>
                {data.hidden} new {data.hidden === 1 ? 'file name' : 'file names'} unavailable
                ·{' '}
              </span>
            )}
            {scopeNote}
          </div>
        </div>
      </CollapsibleContent>
      {mode === 'review' && excluded > 0 && (
        <div className="repair-scope-ack">
          <Checkbox
            id={id}
            checked={acknowledged}
            disabled={disabled}
            aria-describedby={id + '-count'}
            onCheckedChange={(value) => {
              if (!disabled && value !== 'indeterminate' && value !== acknowledged)
                onAcknowledge(value)
            }}
          />
          <Label htmlFor={id}>Acknowledge excluded files</Label>
          <span id={id + '-count'} role="status">
            {excluded} excluded
            <span className="sr-only">. {scopeNote}</span>
          </span>
        </div>
      )}
    </Collapsible>
  )
}
