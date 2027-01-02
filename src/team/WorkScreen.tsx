import { useEffect, useRef, useState } from 'react'
import { ImageIcon, ChevronRight } from 'lucide-react'
import {
  Dialog,
  DialogTrigger,
  DialogTitle,
  DialogContent,
  DialogDescription,
} from '@/components/ui/dialog'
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
          {screens.map((screen, index) => (
            <Picture
              key={project + screen.run}
              project={project}
              id={id}
              screen={screen}
              caption={
                viewed
                  ? screen.tester + ' · Image ' + (index + 1) + ' of ' + screens.length
                  : caption
              }
            />
          ))}
        </div>
      </div>
    </div>
  )
}
function Picture({
  project,
  id,
  screen,
  caption,
}: {
  project: string
  id: string
  screen: Screen
  caption: string
}) {
  const [zoom, setZoom] = useState(false)
  const target = useRef<HTMLDivElement>(null)
  const [enabled, load] = useState(false)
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
  if (view.phase === 'unavailable')
    return <p className="text-xs text-muted-foreground">Screenshot unavailable</p>
  return (
    <div
      ref={target}
      className="shrink-0"
      style={{ width: Math.min(196, Math.round((112 * screen.width) / screen.height)) }}
    >
      <Dialog onOpenChange={() => setZoom(false)}>
        <DialogTrigger asChild>
          <button
            type="button"
            disabled={!src}
            title={caption + ' · ' + label}
            aria-label={
              'Enlarge screenshot from ' + screen.tester + ' · ' + label + ' · ' + caption
            }
            className="group block w-full cursor-zoom-in text-left focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span
              className="block overflow-hidden rounded-md bg-muted ring-1 ring-foreground/10"
              style={{ aspectRatio: screen.width + '/' + screen.height }}
            >
              {src && <img className="size-full object-contain" src={src} alt={caption} />}
            </span>
          </button>
        </DialogTrigger>
        <DialogContent
          style={{ width: 'min(96vw, ' + (screen.width + 40) + 'px)' }}
          className="max-h-[94dvh] max-w-[96vw] grid-cols-1 gap-2 overflow-auto sm:max-w-[96vw]"
        >
          <DialogTitle className="truncate pr-9 text-sm">
            {screen.tester} · {screen.narrow ? 'Phone' : 'Desktop'}
          </DialogTitle>
          <DialogDescription className="sr-only">{caption}</DialogDescription>
          {src && (
            <div className="max-h-[78dvh] min-w-0 overflow-auto">
              <button
                type="button"
                className={zoom ? 'block w-max cursor-zoom-out' : 'block w-full cursor-zoom-in'}
                aria-label={zoom ? 'Fit image' : 'View actual size'}
                onClick={() => setZoom(!zoom)}
              >
                <img
                  src={src}
                  alt={caption}
                  className={zoom ? 'max-w-none' : 'mx-auto max-h-[78dvh] w-full object-contain'}
                />
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
