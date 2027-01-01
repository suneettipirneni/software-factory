import type { ComponentProps } from 'react'
import { Toolbar as Primitive } from 'radix-ui'
import { cn } from 'cn'
import { Button } from './button'
import { Kbd } from './kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip'

export function Toolbar({ className, ...props }: ComponentProps<typeof Primitive.Root>) {
  return (
    <Primitive.Root
      data-slot="toolbar"
      className={cn('flex min-w-0 items-center gap-1', className)}
      {...props}
    />
  )
}

// Radix manages one tab stop and arrow navigation for the whole strip.
export function ToolbarButton({
  label,
  shortcut,
  ...props
}: ComponentProps<typeof Button> & { label: string; shortcut?: string }) {
  return (
    <Tooltip delayDuration={350}>
      <TooltipTrigger asChild>
        <Primitive.Button asChild disabled={props.disabled}>
          <Button type="button" size="icon-sm" variant="ghost" aria-label={label} {...props} />
        </Primitive.Button>
      </TooltipTrigger>
      <TooltipContent sideOffset={6}>
        {label}
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}
