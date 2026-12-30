import type { ReactNode } from 'react'
import { CornerDownRight } from 'lucide-react'

// Keep the reading order and selectable text identical in Team and the inspector.
export function HandoffLine({
  from,
  to,
  context,
  children,
}: {
  from: string
  to: string
  context: string
  children?: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs wrap-anywhere">
      <CornerDownRight className="size-3.5 shrink-0 text-primary" aria-hidden />
      <span className="min-w-0 font-medium">
        <span className="sr-only">Handed off by </span>
        {from}
        <span className="text-muted-foreground"> → </span>
        <strong className="font-semibold text-primary">{to}</strong>
      </span>
      <span className="text-muted-foreground">{context}</span>
      {children}
    </div>
  )
}
