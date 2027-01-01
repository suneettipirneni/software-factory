import type { LucideIcon } from 'lucide-react'
import { Button } from './button'
export function SectionIndex({
  sections,
  label,
}: {
  sections: { id: string; label: string; icon: LucideIcon; count: number }[]
  label: string
}) {
  return (
    <nav aria-label={label} className="section-index">
      {sections.map(({ id, label, icon: Icon, count }) => (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          key={id}
          onClick={(event) => {
            const target = event.currentTarget
              .closest('nav')
              ?.parentElement?.querySelector<HTMLElement>('#' + CSS.escape(id))
            target?.focus({ preventScroll: true })
            target?.scrollIntoView({ block: 'start' })
          }}
        >
          <Icon />
          {label}
          <span>{count}</span>
        </Button>
      ))}
    </nav>
  )
}
