import { useEffect, useRef, useState } from 'react'
import { ImageIcon, ChevronRight } from 'lucide-react'
import { Dialog } from '@/components/ui/dialog'
import { Lightbox } from '@/components/ui/lightbox'
import type { Ticket } from '../../shared/production/contracts'
import { useQaFeed } from '../production/qaFeed'
import { useProjectWork } from '../production/ProjectWork'

type Screen = NonNullable<Ticket['screens']>[number]

export function WorkScreen({
  id,
  screens,
  caption,
}: {
  id: string
  screens: Screen[]
  caption: string
}) {
  const {
    desk: { project },
  } = useProjectWork()
  const [expanded, setExpanded] = useState(true)
  const [selected, select] = useState<string>()
  const trigger = useRef<HTMLButtonElement | null>(null)
  const active = screens.findIndex((s) => s.run === selected)
  if (!project) return null
  const viewed = screens[0]?.viewed
  return (
    <div className="min-w-0 py-0.5">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-ring"
      >
        <ImageIcon size={14} aria-hidden />
        {viewed
          ? 'Viewed ' + screens.length + (screens.length === 1 ? ' image' : ' images')
          : 'Shared screenshot'}
        <ChevronRight size={14} aria-hidden className={expanded ? 'rotate-90' : ''} />
      </button>
      <div hidden={!expanded}>
        <div className="mt-2 ml-1.5 flex min-w-0 gap-2 overflow-x-auto border-l border-border pl-3 pb-1">
          <Dialog
            open={active >= 0}
            onOpenChange={(open) => {
              if (!open) select(undefined)
            }}
          >
            {screens.map((screen, index) => (
              <Picture
                key={project + screen.run}
                project={project}
                id={id}
                screen={screen}
                open={(button) => {
                  trigger.current = button
                  select(screen.run)
                }}
                active={index === active}
                gallery={{ index, count: screens.length, move: (i) => select(screens[i].run) }}
                trigger={trigger}
                caption={
                  viewed
                    ? screen.tester + ' · Image ' + (index + 1) + ' of ' + screens.length
                    : caption
                }
              />
            ))}
          </Dialog>
        </div>
      </div>
    </div>
  )
}
function Picture({
  project,
  active,
  gallery,
  open,
  trigger,
  id,
  screen,
  caption,
}: {
  active: boolean
  gallery: { index: number; count: number; move: (index: number) => void }
  open: (button: HTMLButtonElement) => void
  trigger: React.RefObject<HTMLButtonElement | null>
  project: string
  id: string
  screen: Screen
  caption: string
}) {
  const target = useRef<HTMLDivElement>(null)
  const [enabled, load] = useState(false)
  useEffect(() => {
    if (active) load(true)
  }, [active])
  useEffect(() => {
    const el = target.current
    if (!el) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        load(true)
        observer.disconnect()
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const { frame, view } = useQaFeed(project, id, screen, { enabled })
  const label = (screen.narrow ? 'Phone' : 'Desktop') + ' · ' + screen.width + ' × ' + screen.height
  const src = frame && 'data:image/jpeg;base64,' + frame.image
  const unavailable = view.phase === 'unavailable'
  return (
    <div
      ref={target}
      className="shrink-0"
      style={{ width: Math.min(196, Math.round((112 * screen.width) / screen.height)) }}
    >
      <button
        type="button"
        onClick={(e) => open(e.currentTarget)}
        aria-haspopup="dialog"
        disabled={!src}
        title={caption + ' · ' + label}
        aria-label={'Enlarge screenshot from ' + screen.tester + ' · ' + label + ' · ' + caption}
        className="block w-full cursor-zoom-in text-left focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span
          className="block overflow-hidden rounded-md bg-muted ring-1 ring-foreground/10"
          style={{ aspectRatio: screen.width + '/' + screen.height }}
        >
          {src ? (
            <img className="size-full object-contain" src={src} alt={caption} />
          ) : unavailable ? (
            <span className="text-xs">Expired</span>
          ) : null}
        </span>
      </button>
      {active && (
        <Lightbox
          fullscreen
          returnFocus={trigger}
          title={screen.tester ?? 'Preview'}
          caption={caption}
          gallery={gallery.count > 1 ? gallery : undefined}
          media={src ? { kind: 'image', url: src } : undefined}
        >
          <p role="status">{unavailable ? 'Screenshot unavailable' : 'Loading image…'}</p>
        </Lightbox>
      )}
    </div>
  )
}
