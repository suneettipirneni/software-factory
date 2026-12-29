import { useState } from 'react'
import { MultiFileDiff } from '@pierre/diffs/react'
import { ArrowLeftRight, Columns2, History, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldLabel } from '@/components/ui/field'
import { Badge } from '@/components/ui/badge'
import { Toggle } from '@/components/ui/toggle'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
} from '@/components/ui/dialog'
import { Empty, EmptyTitle, EmptyDescription } from '@/components/ui/empty'
import { Choice } from '../ui'
import type { Library, RecordItem } from './library'
import { duplicateName, revisions, type Revision } from './knowledge'

type Props = { item: RecordItem; library: Library; onClose: () => void }

function caption(version: Revision) {
  return [
    version.savedAt
      ? new Date(version.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
      : 'Original reference',
    version.restoredFrom ? 'Restored from version ' + version.restoredFrom : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

function file(version: Revision) {
  return { name: 'reference.md', contents: '# ' + version.name + '\n\n' + version.body + '\n' }
}

export default function KnowledgeHistory({ item, library, onClose }: Props) {
  const versions = revisions(item)
  const current = versions.length
  const labels = versions.map((_, i) => 'Version ' + (i + 1))
  const [before, setBefore] = useState(Math.max(1, current - 1))
  const [after, setAfter] = useState(current)
  const [approved, approve] = useState<number>()
  const [split, toggle] = useState(false)
  const from = versions[before - 1]
  const to = versions[after - 1]
  const conflict = duplicateName(library.data, { ...item, name: from.name })
  const identical = from.name === to.name && from.body === to.body
  function restore() {
    if (!library.restore(item.id, before, approved === before)) return
    toast.success('Version ' + before + ' restored as version ' + (current + 1))
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] min-w-0 grid-cols-1 overflow-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History />
            Version history
          </DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-2">
            <span>{item.name}</span>
            <Badge variant="secondary">Current · Version {current}</Badge>
          </DialogDescription>
        </DialogHeader>
        {current === 1 ? (
          <Empty>
            <EmptyTitle>One version saved</EmptyTitle>
            <EmptyDescription>
              Editing this reference keeps a copy here for comparison and recovery.
            </EmptyDescription>
          </Empty>
        ) : (
          <>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2">
              <div className="flex flex-col gap-2">
                <span className="text-xs text-muted-foreground">Before</span>
                <Choice
                  label="Before version"
                  value={labels[before - 1]}
                  options={labels}
                  onChange={(v) => setBefore(labels.indexOf(v) + 1)}
                />
                <span className="text-xs text-muted-foreground">{caption(from)}</span>
              </div>
              <Button
                className="mt-6"
                variant="ghost"
                size="icon"
                title="Swap versions"
                onClick={() => {
                  setBefore(after)
                  setAfter(before)
                }}
              >
                <ArrowLeftRight />
              </Button>
              <div className="flex flex-col gap-2">
                <span className="text-xs text-muted-foreground">After</span>
                <Choice
                  label="After version"
                  value={labels[after - 1]}
                  options={labels}
                  onChange={(v) => setAfter(labels.indexOf(v) + 1)}
                />
                <span className="text-xs text-muted-foreground">{caption(to)}</span>
              </div>
            </div>
            <div className="min-w-0 overflow-hidden rounded-lg border [--diffs-font-family:var(--font-mono)] [--diffs-font-size:12px]">
              <div className="flex items-center gap-3 px-3 py-2">
                <span className="mr-auto text-sm">Changes</span>
                <Toggle
                  size="sm"
                  aria-label="Split comparison"
                  pressed={split}
                  onPressedChange={toggle}
                >
                  <Columns2 data-icon="inline-start" />
                  Split
                </Toggle>
              </div>
              {identical ? (
                <Empty>
                  <EmptyTitle>These versions are identical</EmptyTitle>
                </Empty>
              ) : (
                <div className="max-h-[40dvh] overflow-auto">
                  <MultiFileDiff
                    oldFile={file(from)}
                    newFile={file(to)}
                    options={{
                      themeType: 'dark',
                      diffStyle: split ? 'split' : 'unified',
                      disableFileHeader: true,
                      overflow: 'wrap',
                    }}
                  />
                </div>
              )}
            </div>
            {!item.repo && (
              <Field orientation="horizontal">
                <Checkbox
                  id="restore-all"
                  checked={approved === before}
                  onCheckedChange={(v) => approve(v === true ? before : undefined)}
                />
                <FieldLabel htmlFor="restore-all">
                  Restore version {before} in all projects
                </FieldLabel>
              </Field>
            )}
            <DialogFooter className="items-center">
              <p className="mr-auto text-xs text-muted-foreground">
                {conflict
                  ? 'Another reference uses this name. Rename it first.'
                  : before === current
                    ? 'Choose an earlier version under Before.'
                    : 'Restore creates a new version. Earlier session prompts stay unchanged.'}
              </p>
              <Button
                disabled={before === current || conflict || (!item.repo && approved !== before)}
                onClick={restore}
              >
                <RotateCcw data-icon="inline-start" />
                Restore version {before}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
