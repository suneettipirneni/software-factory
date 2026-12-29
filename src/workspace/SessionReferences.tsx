import { lazy, Suspense, useState } from 'react'
import { BookOpen, ChevronDown, Copy } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogContent,
  DialogDescription,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import type { RecordItem } from '../../shared/contracts'
import { copy } from '../transcript/copy'
import { auditReferences, type ReferenceSource } from './referenceAudit'
import './sessionReferences.css'

const Diff = lazy(async () => ({ default: (await import('@pierre/diffs/react')).MultiFileDiff }))
const labels = {
  current: 'Current',
  changed: 'Updated',
  missing: 'Unavailable',
  ambiguous: 'Duplicate ID',
  unverified: 'Unverified',
}
type Source = ReturnType<typeof auditReferences>[number]

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function VersionInfo({
  label,
  version,
  repo,
  savedAt,
  body,
  renamed,
}: {
  label: string
  version: number
  repo?: string
  savedAt?: number
  body: string
  renamed?: string
}) {
  const date = savedAt === undefined ? undefined : new Date(savedAt)
  const action = 'Copy ' + label.toLowerCase() + ' text'
  return (
    <div className="reference-version">
      <div>
        <span className="font-medium text-foreground">
          {label} · v{version}
        </span>
        {renamed && <span className="text-foreground">{renamed}</span>}
        <span>{repo ?? 'All projects'}</span>
        {date && Number.isFinite(date.getTime()) ? (
          <time dateTime={date.toISOString()} title={date.toLocaleString()}>
            {dateFormat.format(date)}
          </time>
        ) : (
          <span>Undated</span>
        )}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={action}
        title={action}
        onClick={() => copy(body)}
      >
        <Copy />
      </Button>
    </div>
  )
}

// Pierre marks both unterminated lines. Hide that shared condition only in the diff.
function comparisonSuffix(before: string, after: string) {
  return before && after && !/[\r\n]$/.test(before) && !/[\r\n]$/.test(after) ? '\n' : ''
}

function Comparison({ before, after }: { before: string; after: string }) {
  if (before === after) {
    return <p className="text-muted-foreground">The reference text is unchanged.</p>
  }
  const suffix = comparisonSuffix(before, after)
  return (
    <Suspense fallback={<p role="status">Comparing revisions…</p>}>
      <Diff
        oldFile={{ name: 'reference.md', contents: before + suffix }}
        newFile={{ name: 'reference.md', contents: after + suffix }}
        options={{
          themeType: 'dark',
          diffStyle: 'unified',
          disableFileHeader: true,
          overflow: 'wrap',
        }}
      />
    </Suspense>
  )
}

function Revision({
  source,
  initial,
  queued,
}: {
  source: Source
  initial: boolean
  queued: boolean
}) {
  const { saved, note, phase } = source
  const text = saved?.body ?? note?.body
  const version = saved?.receipt.version
  const name = saved?.receipt.name ?? note?.name ?? 'Unavailable reference'
  const original = queued ? 'Queued' : 'Original'
  const currentVersion = (note?.history?.length ?? 0) + 1
  return (
    <Collapsible defaultOpen={initial} className="border-t">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="reference-toggle w-full gap-2 justify-start p-2 h-auto text-left [&[aria-expanded=true]>svg]:rotate-180"
        >
          <ChevronDown className="transition-transform" />
          <span className="reference-title flex-1 min-w-0 truncate" title={name}>
            {name}
          </span>
          {version && (
            <span className="reference-number font-mono text-xs text-muted-foreground">
              v{version}
            </span>
          )}
          <Badge variant="secondary" className={phase === 'current' ? '' : 'text-amber-300'}>
            {labels[phase]}
          </Badge>
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="reference-detail">
          {saved ? (
            <VersionInfo label={original} {...saved.receipt} body={saved.body} />
          ) : (
            <p>This session has no verified snapshot. Check its initial instructions.</p>
          )}
          {!note && (
            <p>
              {phase === 'ambiguous'
                ? 'Multiple references share this ID. A current version cannot be identified.'
                : 'No current version is available in this project.'}
            </p>
          )}
          {note && phase !== 'current' && (
            <VersionInfo
              label="Current version"
              version={currentVersion}
              repo={note.repo}
              savedAt={note.savedAt}
              body={note.body}
              renamed={note.name !== name ? note.name : undefined}
            />
          )}
          {phase === 'changed' && saved && note ? (
            <Tabs defaultValue="changes" className="min-w-0 text-foreground">
              <TabsList aria-label={name + ' versions'}>
                <TabsTrigger value="changes">Changes</TabsTrigger>
                <TabsTrigger value="original">{original}</TabsTrigger>
                <TabsTrigger value="current">Current</TabsTrigger>
              </TabsList>
              <TabsContent value="changes" className="max-h-[45dvh] overflow-auto">
                <Comparison before={saved.body} after={note.body} />
              </TabsContent>
              <TabsContent value="original">
                <Text body={saved.body} />
              </TabsContent>
              <TabsContent value="current">
                <Text body={note.body} />
              </TabsContent>
            </Tabs>
          ) : (
            text !== undefined && <Text body={text} />
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

function Text({ body }: { body: string }) {
  return (
    <pre tabIndex={0} className="reference-text rounded-md text-foreground">
      {body}
    </pre>
  )
}

export function SessionReferences({
  task,
  notes,
  compare = false,
  reviewIds,
}: {
  task: ReferenceSource
  notes: RecordItem[]
  compare?: boolean
  reviewIds?: string[]
}) {
  const [open, setOpen] = useState(false)
  const count = task.references?.length
  if (!count) return null
  // Receipt offsets are positional, so filter only after auditing the original list.
  const rows = open
    ? auditReferences(task, notes).filter((row) => !reviewIds || reviewIds.includes(row.id))
    : []
  const first = Math.max(
    0,
    rows.findIndex((r) => r.phase !== 'current'),
  )
  const queued = task.stage === 'Queued'
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant={compare ? 'outline' : 'ghost'}
          type="button"
          size="xs"
          className={compare ? 'self-start' : 'ml-auto shrink-0'}
          aria-label={compare ? 'Compare references' : 'Session references'}
          title={compare ? 'Compare references' : 'Session references'}
        >
          <BookOpen />
          {compare ? 'Compare references' : count}
        </Button>
      </DialogTrigger>
      <DialogContent className="reference-dialog min-w-0 max-h-[85dvh] overflow-auto grid-cols-1 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Session references</DialogTitle>
          <DialogDescription>
            {queued
              ? 'Compare queued knowledge with the current library.'
              : 'Compare the references in the first prompt with the current library.'}
          </DialogDescription>
        </DialogHeader>
        <div className="min-w-0">
          {rows.map((source, i) => (
            <Revision
              key={[task.id, source.id, i, source.phase].join(':')}
              source={source}
              initial={i === first}
              queued={queued}
            />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
