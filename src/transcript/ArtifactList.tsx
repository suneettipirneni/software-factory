import { Paperclip } from 'lucide-react'
import {
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
} from '@/components/ui/trace'
import { ArtifactFile } from './ArtifactFile'
import type { turnArtifacts } from './artifactSources'

export function ArtifactList({
  items,
  compact = false,
  context,
  videoAction,
}: {
  items: ReturnType<typeof turnArtifacts>
  compact?: boolean
  videoAction?: import('./ArtifactFile').VideoAction
  context?: string
}) {
  if (!items.length) return null
  const files = (
    <div className="grid min-w-0 gap-1.5" role="group" aria-label="Delivery artifacts">
      {items.map(({ file, source }) => (
        <ArtifactFile
          key={file.job + ':' + file.id}
          videoAction={videoAction}
          items={items}
          file={file}
          task={source}
          context={context || source.profile || source.goalRole || source.agent}
        />
      ))}
    </div>
  )
  if (!compact) return files
  const size = items.reduce((total, item) => total + item.file.bytes, 0)
  return (
    <TraceCollapsible className="gap-0.5">
      <TraceCollapsibleTrigger className="gap-2 text-xs">
        <Paperclip className="size-3.5" />
        <span className="font-medium text-foreground">
          {items.length} {items.length === 1 ? 'artifact' : 'artifacts'}
        </span>
        <span className="tabular-nums">
          {size < 1024
            ? size + ' B'
            : size < 1048576
              ? Math.ceil(size / 1024) + ' KiB'
              : (size / 1048576).toFixed(1) + ' MiB'}
        </span>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="max-h-60 overflow-y-auto scroll-fade-y">
        {files}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}
