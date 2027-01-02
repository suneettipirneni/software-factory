import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  X,
} from 'lucide-react'
import { Button } from './button'
import { DialogClose, DialogContent, DialogDescription, DialogTitle } from './dialog'
import './lightbox.css'

type Media = { kind: 'image' | 'video' | 'text' | 'file'; url: string; text?: string }
type Props = {
  fullscreen?: boolean
  returnFocus?: React.RefObject<HTMLElement | null>
  title: string
  caption: string
  media?: Media
  children?: ReactNode
  startAt?: number
  afterPlayback?: (pause: () => number) => ReactNode
  videoLabel?: string
  download?: { name: string; label: string }
  gallery?: { index: number; count: number; move: (index: number) => void }
}

// Render inside a shadcn Dialog. The caller owns the URL and its lifetime.
export function Lightbox({
  fullscreen,
  returnFocus,
  title,
  caption,
  media,
  children,
  videoLabel,
  afterPlayback,
  startAt,
  download,
  gallery,
}: Props) {
  const [zoom, setZoom] = useState(100)
  const [expanded, expand] = useState(!!fullscreen)
  const [decode, setDecode] = useState<'loading' | 'loaded' | 'failed'>('loading')
  const video = useRef<HTMLVideoElement>(null)
  function pause() {
    video.current?.pause()
    return video.current?.currentTime ?? NaN
  }
  const viewport = useRef<HTMLDivElement>(null)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const image = media?.kind === 'image' && decode !== 'failed'
  const step = (delta: number) => setZoom((value) => Math.min(400, Math.max(100, value + delta)))
  const navigate = (delta: number) => {
    if (!gallery) return
    const next = gallery.index + delta
    if (next >= 0 && next < gallery.count) gallery.move(next)
  }
  useLayoutEffect(() => {
    const el = viewport.current
    if (el) {
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2
      el.scrollTop = (el.scrollHeight - el.clientHeight) / 2
    }
  }, [zoom, expanded])
  return (
    <DialogContent
      showCloseButton={false}
      onCloseAutoFocus={(e) => {
        if (returnFocus?.current?.isConnected) {
          e.preventDefault()
          returnFocus.current.focus({ preventScroll: true })
        }
      }}
      className="media-lightbox"
      data-expanded={expanded}
      onKeyDown={(e) => {
        if (e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLVideoElement) return
        if (e.key === 'ArrowRight' && gallery) navigate(1)
        else if (e.key === 'ArrowLeft' && gallery) navigate(-1)
        else if (image && ['+', '='].includes(e.key)) step(25)
        else if (image && e.key === '-') step(-25)
        else if (image && e.key === '0') setZoom(100)
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <header>
        <DialogTitle className="min-w-0 flex-1 truncate text-sm" title={title}>
          {title}
        </DialogTitle>
        {gallery && (
          <div className="flex items-center gap-1 text-xs tabular-nums">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Previous item"
              disabled={gallery.index === 0}
              onClick={() => navigate(-1)}
            >
              <ChevronLeft />
            </Button>
            <span aria-live="polite">
              {gallery.index + 1} / {gallery.count}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Next item"
              disabled={gallery.index === gallery.count - 1}
              onClick={() => navigate(1)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={expanded ? 'Restore viewer' : 'Expand viewer'}
          onClick={() => expand(!expanded)}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </Button>
        <DialogClose asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Close">
            <X />
          </Button>
        </DialogClose>
      </header>
      <div
        className="lightbox-stage"
        ref={viewport}
        data-pan={image && zoom > 100}
        style={image && gallery && zoom === 100 ? { touchAction: 'pan-y pinch-zoom' } : undefined}
        onTouchStart={(e) => {
          const point = e.touches[0]
          swipe.current =
            image && gallery && zoom === 100 && e.touches.length === 1
              ? { x: point.clientX, y: point.clientY }
              : null
        }}
        onTouchCancel={() => {
          swipe.current = null
        }}
        onTouchEnd={(e) => {
          const start = swipe.current
          swipe.current = null
          if (!start || e.touches.length || !e.changedTouches.length) return
          const point = e.changedTouches[0]
          const dx = point.clientX - start.x
          if (Math.abs(dx) > Math.max(48, Math.abs(point.clientY - start.y) * 1.5))
            navigate(dx < 0 ? 1 : -1)
        }}
        onPointerDown={(e) => {
          if (!image || zoom === 100 || e.button !== 0) return
          const el = e.currentTarget
          el.setPointerCapture(e.pointerId)
          drag.current = {
            id: e.pointerId,
            x: e.clientX + el.scrollLeft,
            y: e.clientY + el.scrollTop,
          }
        }}
        onPointerMove={(e) => {
          const start = drag.current
          if (start?.id === e.pointerId)
            e.currentTarget.scrollTo(start.x - e.clientX, start.y - e.clientY)
        }}
        onLostPointerCapture={() => (drag.current = null)}
      >
        {!media ? (
          children
        ) : decode === 'failed' ? (
          <p role="alert">Unable to play or display this file.</p>
        ) : media.kind === 'image' ? (
          <img
            src={media.url}
            alt={caption}
            draggable={false}
            onDoubleClick={() => setZoom(zoom === 100 ? 200 : 100)}
            style={{ width: zoom + '%', height: zoom + '%' }}
            onLoad={() => setDecode('loaded')}
            onError={() => setDecode('failed')}
          />
        ) : media.kind === 'video' ? (
          <video
            ref={video}
            controls
            playsInline
            aria-label={videoLabel ?? title}
            onLoadedMetadata={(event) => {
              if (startAt !== undefined && Number.isFinite(startAt) && startAt >= 0)
                event.currentTarget.currentTime = Math.min(
                  startAt,
                  event.currentTarget.duration || startAt,
                )
            }}
            onPlaying={() => setDecode('loaded')}
            src={media.url}
            onError={() => setDecode('failed')}
          />
        ) : media.kind === 'text' ? (
          <pre>{media.text}</pre>
        ) : (
          <p>Download this file to inspect it locally.</p>
        )}
      </div>
      <footer>
        <DialogDescription className="max-h-20 min-w-0 flex-auto overflow-auto text-xs wrap-anywhere">
          {caption}
        </DialogDescription>
        {image && (
          <div className="flex items-center rounded-lg border">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Zoom out"
              disabled={zoom === 100}
              onClick={() => step(-25)}
            >
              <Minus />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="w-14 tabular-nums"
              aria-label="Fit image"
              onClick={() => setZoom(100)}
            >
              {zoom}%
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Zoom in"
              disabled={zoom === 400}
              onClick={() => step(25)}
            >
              <Plus />
            </Button>
          </div>
        )}
        {media?.kind === 'video' && decode === 'loaded' && afterPlayback?.(pause)}
        {media && download && (
          <Button asChild size="sm" variant="secondary">
            <a href={media.url} download={download.name}>
              <Download />
              {download.label}
            </a>
          </Button>
        )}
      </footer>
    </DialogContent>
  )
}
