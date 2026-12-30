import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from '@/components/ui/accordion'
import { FileCode2, Terminal } from 'lucide-react'
import { shellWrites } from '../../shared/shellWrites'
import type { Task } from '../tasks/types'

export function recordedWrites(task: Task) {
  if (task.source !== 'Codex') return []
  return task.entries.flatMap((entry) => {
    if (
      entry.kind !== 'tool' ||
      entry.toolState !== 'output-available' ||
      !entry.text.startsWith('Run  ')
    )
      return []
    return shellWrites(entry.text.slice(5))
  })
}

export function ShellWrites({
  writes,
  mixed,
}: {
  writes: ReturnType<typeof recordedWrites>
  mixed: boolean
}) {
  return (
    <section
      aria-label="Shell writes"
      className={'overflow-auto border-b ' + (mixed ? 'max-h-[35%] shrink-0' : 'min-h-0 flex-1')}
    >
      <div className="flex items-center gap-2 px-3 pt-3 text-xs font-medium">
        <Terminal className="size-3.5" />
        Shell writes<span className="text-muted-foreground">{writes.length}</span>
      </div>
      <p className="px-3 py-2 text-xs text-muted-foreground">
        Recorded command input. Check the working tree for the final diff.
      </p>
      <Accordion type="single" collapsible>
        {writes.map((w, i) => (
          <AccordionItem key={i} value={String(i)}>
            <AccordionTrigger className="min-w-0 items-center gap-2 rounded-none px-3 py-2 text-xs hover:bg-muted hover:no-underline">
              <FileCode2 className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate font-mono" title={w.path}>
                {w.path}
              </span>
              <span className="shrink-0 text-muted-foreground">
                {!w.complete ? 'Partial input' : w.mode === 'append' ? 'Append' : 'Write'}
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <pre className="bg-muted/40">{w.body || 'Empty input'}</pre>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  )
}
