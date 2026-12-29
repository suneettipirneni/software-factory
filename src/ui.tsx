import { cn } from 'cn'
import { type ReactNode } from 'react'
import { ChevronDown, CodeXml, FileText } from 'lucide-react'
import type { Agent } from './tasks/types'
import {
  Dialog as Root,
  DialogContent,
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
export function Mark({ agent }: { agent: Agent }) {
  return agent === 'Codex' ? <CodeXml /> : <FileText />
}
export function Dialog({
  title,
  description,
  wide,
  close,
  children,
}: {
  title: string
  description?: string
  wide?: boolean
  close: () => void
  children: ReactNode
}) {
  return (
    <Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        className={cn(
          'max-h-[92dvh] grid-cols-1 overflow-auto',
          wide && 'grid-rows-[auto_minmax(0,1fr)] overflow-hidden sm:max-w-2xl',
        )}
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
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
