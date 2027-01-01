import './components/ui/formSurface.css'
import { cn } from 'cn'
import { type ReactNode, useState } from 'react'
import { ChevronDown, CodeXml, FileText, Maximize2, Minimize2, X } from 'lucide-react'
import type { Agent } from './tasks/types'
import {
  Dialog as Root,
  DialogContent,
  DialogClose,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
} from '@/components/ui/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import './components/ui/workspaceDialog.css'
export function Mark({ agent }: { agent: Agent }) {
  return agent === 'Codex' ? <CodeXml /> : <FileText />
}
export function Dialog({
  title,
  description,
  wide,
  initialFocus,
  decision,
  close,
  children,
}: {
  title: string
  description?: string
  wide?: boolean
  initialFocus?: string
  decision?: boolean
  close: () => void
  children: ReactNode
}) {
  const [size, resize] = useState<'default' | 'expanded'>('default')
  const [opener] = useState(() => {
    if (typeof document === 'undefined') return null
    const active = document.activeElement
    // A menu item unmounts as its dialog opens. Return to its persistent trigger.
    const trigger = active?.closest('[role="menu"]')?.getAttribute('aria-labelledby')
    return trigger ? document.getElementById(trigger) : active
  })
  const expanded = size === 'expanded'
  const label = expanded ? 'Restore dialog size' : 'Expand dialog'
  return (
    <Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        showCloseButton={false}
        data-decision={decision || undefined}
        onCloseAutoFocus={(event) => {
          if (
            opener instanceof HTMLElement &&
            opener.isConnected &&
            document.activeElement === document.body
          ) {
            event.preventDefault()
            opener.focus()
          }
        }}
        onOpenAutoFocus={(event) => {
          const target = initialFocus && document.getElementById(initialFocus)
          if (target) {
            event.preventDefault()
            target.focus()
          }
        }}
        data-workspace-dialog={size}
        {...(description ? {} : { 'aria-describedby': undefined })}
        className={cn(
          'max-h-[92dvh] grid-cols-1 overflow-auto',
          wide && 'grid-rows-[auto_minmax(0,1fr)] overflow-hidden sm:max-w-2xl',
        )}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
        {/* Keep the first field ahead of the window controls in the focus order. */}
        <div className="dialog-window-actions">
          {!decision && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title={label}
              aria-label={label}
              onClick={() => resize(expanded ? 'default' : 'expanded')}
            >
              {expanded ? <Minimize2 /> : <Maximize2 />}
            </Button>
          )}
          {/* Retire the old press target so DialogContent can block a repeat across decisions. */}
          <DialogClose key={decision ? 'decision' : 'dialog'} asChild>
            <Button type="button" variant="ghost" size="icon-sm" title="Close" aria-label="Close">
              <X />
            </Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Root>
  )
}
export function Menu({
  label,
  trigger,
  children,
  icon = false,
  chevron = false,
}: {
  label: string
  trigger: ReactNode
  children: ReactNode
  icon?: boolean
  chevron?: boolean
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={icon ? 'ghost' : 'outline'}
          title={label}
          aria-label={icon ? label : undefined}
          size={icon ? 'icon' : 'default'}
        >
          {trigger}
          {chevron && <ChevronDown data-icon="inline-end" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuGroup>{children}</DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
export function Choice({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: string[]
  value: string
  onChange: (name: string) => void
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map((o) => (
            <SelectItem key={o} value={o}>
              {o}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
