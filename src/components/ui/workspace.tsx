import type { ComponentProps } from 'react'
import { cn } from 'cn'
import './workspace.css'

export function WorkspacePage({
  className,
  flush = false,
  ...props
}: ComponentProps<'div'> & { flush?: boolean }) {
  return (
    <div
      data-slot="workspace-page"
      data-flush={flush}
      className={cn('page', className)}
      {...props}
    />
  )
}
type ToolbarProps =
  (ComponentProps<'div'> & { as?: 'div' | 'header' }) | (ComponentProps<'form'> & { as: 'form' })
export function WorkspaceToolbar(props: ToolbarProps) {
  const className = cn('toolbar', props.className)
  if (props.as === 'form') {
    const { as: Tag, ...rest } = props
    return <Tag data-slot="workspace-toolbar" {...rest} className={className} />
  }
  const { as: Tag = 'div', ...rest } = props
  return <Tag data-slot="workspace-toolbar" {...rest} className={className} />
}
