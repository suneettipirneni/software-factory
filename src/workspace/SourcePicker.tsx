import { useEffect, useState } from 'react'
import { FileCode2, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandDialog,
  CommandInput,
  CommandItem,
  CommandList,
  CommandEmpty,
} from '@/components/ui/command'
import type { SourceFile } from '../../shared/codebase'

export function SourcePicker({
  files,
  open,
}: {
  files: SourceFile[]
  open: (ref: string) => void
}) {
  const [visible, show] = useState(false)
  const [query, search] = useState('')
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'p' &&
        !e.shiftKey &&
        !document.querySelector('[role="dialog"]')
      ) {
        e.preventDefault()
        show(true)
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
  const match = query.trim().match(/^(.*?)(?::|#L)(\d{1,7})(?:-L?(\d{1,7}))?$/)
  const line =
    match && +match[2]
      ? '#L' +
        Number(match[2]) +
        (Number(match[3]) > Number(match[2]) ? '-L' + Number(match[3]) : '')
      : ''
  const term = (match?.[1] ?? query).toLowerCase().trim()
  const results = visible
    ? files
        .filter((f) => f.path.toLowerCase().includes(term))
        .sort((a, b) => a.path.length - b.path.length)
        .slice(0, 60)
    : []
  return (
    <>
      <Button variant="outline" size="sm" title="Go to file (⌘/Ctrl P)" onClick={() => show(true)}>
        <Search />
        Find file
      </Button>
      <CommandDialog
        open={visible}
        onOpenChange={(v) => {
          show(v)
          search('')
        }}
        title="Go to file"
        description="Search by path and optionally add a line number"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Find file by path or name:line…"
            value={query}
            onValueChange={search}
          />
          <CommandList>
            <CommandEmpty>No matching source files</CommandEmpty>
            {results.map((f) => (
              <CommandItem
                value={f.id}
                key={f.id}
                onSelect={() => {
                  show(false)
                  search('')
                  open(f.path + line)
                }}
              >
                <FileCode2 />
                <span className="truncate font-mono text-xs">{f.path}</span>
                {line && <span className="ml-auto text-xs text-muted-foreground">{line}</span>}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  )
}
