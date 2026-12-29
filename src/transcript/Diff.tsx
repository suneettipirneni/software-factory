import { lazy, Suspense } from 'react'
import { File, ChevronDown, Copy } from 'lucide-react'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible'
import { Button } from '@/components/ui/button'
import type { Entry } from '../tasks/types'
import { copy } from './copy'
const CodeDiff = lazy(() => import('./CodeDiff'))
export function Diff({ entry, preview = false }: { entry: Entry; preview?: boolean }) {
  const lines = entry.detail?.split('\n') || []
  const added = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++ ')).length
  const removed = lines.filter((l) => l.startsWith('-') && !l.startsWith('--- ')).length
  return (
    <Collapsible className="diff" defaultOpen={!preview}>
      <CollapsibleTrigger>
        <File />
        <span className="truncate">{entry.text}</span>
        {added + removed > 0 && (
          <>
            <b>+{added}</b>
            <em>−{removed}</em>
          </>
        )}
        <ChevronDown />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <Suspense fallback={<pre>Loading patch…</pre>}>
          <CodeDiff entry={entry} />
        </Suspense>
        <Button variant="ghost" size="xs" onClick={() => copy(entry.detail || entry.text)}>
          <Copy />
          Copy patch
        </Button>
      </CollapsibleContent>
    </Collapsible>
  )
}
