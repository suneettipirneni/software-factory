import { ArrowDownToLine, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { PatchFilter, ReviewCursor, reviewProgress } from './patchIndex'
import './revisions.css'

export function RevisionBar({
  progress,
  filter,
  navigate,
  next,
}: {
  progress: ReturnType<typeof reviewProgress>
  filter: PatchFilter
  navigate: (to: ReviewCursor) => void
  next?: string
}) {
  const total = progress.filters['All revisions'].length
  const count = progress.reviewed.length
  return (
    <div className="revision-bar">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="xs" aria-label="Filter patch revisions">
            {filter}
            <ChevronDown data-icon="inline-end" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuRadioGroup
            value={filter}
            onValueChange={(value) => navigate({ phase: 'browse', filter: value as PatchFilter })}
          >
            {Object.entries(progress.filters).map(([name, rows]) => (
              <DropdownMenuRadioItem key={name} value={name}>
                {name}
                <span className="ml-auto pl-4 text-xs text-muted-foreground">{rows.length}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Progress value={(100 * count) / total} aria-label="Revision review progress" />
      <span aria-live="polite">
        {count}/{total} reviewed
      </span>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label="Next unreviewed patch"
        title="Next unreviewed patch"
        disabled={!next}
        onClick={() => next && navigate({ phase: 'revision', id: next })}
      >
        <ArrowDownToLine />
      </Button>
    </div>
  )
}
