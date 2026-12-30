import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

// Measure the pane once for the entire feed. It can be narrower than the window.
export function useCompactActions() {
  const pane = useRef<HTMLElement>(null)
  const [layout, setLayout] = useState<'menu' | 'floating' | 'inline'>('inline')
  useLayoutEffect(() => {
    const view = pane.current
    if (!view) return
    const touch = matchMedia('(hover: none), (pointer: coarse)')
    const measure = () =>
      setLayout(
        touch.matches || view.clientWidth < 390
          ? 'menu'
          : view.clientWidth < 640
            ? 'floating'
            : 'inline',
      )
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(view)
    touch.addEventListener('change', measure)
    return () => {
      observer.disconnect()
      touch.removeEventListener('change', measure)
    }
  }, [])
  return { pane, compact: layout !== 'inline', menu: layout === 'menu' }
}

export function MessageActions({ compact, children }: { compact: boolean; children: ReactNode }) {
  if (!compact) return <div className="team-quick-actions">{children}</div>
  return <MoreActions>{children}</MoreActions>
}

function MoreActions({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label="More message actions">
          <Ellipsis />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Message actions"
        className="team-more-actions"
        align="end"
        collisionPadding={8}
        onClick={(event) => {
          const button = (event.target as HTMLElement).closest('button')
          if (button && !button.hasAttribute('aria-pressed')) setOpen(false)
        }}
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}
