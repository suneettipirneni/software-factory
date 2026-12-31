import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowUpRight,
  BellOff,
  CircleHelp,
  ClipboardCheck,
  MessageSquare,
  OctagonAlert,
  X,
  MessagesSquare,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { channelName, excerpt, summary, type Signal } from './signals'
import { thread } from './delivery'
import type { Notifications } from './useNotifications'
import './notifications.css'

export const icons = {
  question: CircleHelp,
  blocked: OctagonAlert,
  review: ClipboardCheck,
  direct: MessageSquare,
  reply: MessagesSquare,
  update: MessageSquare,
}
type Props = {
  alerts: Notifications
  signal: Signal
  open: (signal: Signal) => void
  history: () => void
}

// Mount the polite region before its first announcement. The portal itself
// never moves focus from the composer, even on an urgent update.
export function NotificationToast({ alerts, open, history }: Omit<Props, 'signal'>) {
  const signal = alerts.latest
  return (
    <>
      <span className="sr-only" role="status" aria-atomic="true">
        {signal &&
          [
            channelName(signal.post),
            summary(signal),
            alerts.options.preview && excerpt(signal.detail),
            'Open recent notifications with Alt Shift N',
          ]
            .filter(Boolean)
            .join('. ')}
      </span>
      {signal && (
        <Toast key={signal.key} signal={signal} alerts={alerts} open={open} history={history} />
      )}
    </>
  )
}

function Toast({ alerts, signal, open, history }: Props) {
  const [hover, pointer] = useState(false)
  const [focused, focus] = useState(false)
  const before = useRef<HTMLElement | null>(null)
  const { key, kind } = signal
  const Icon = icons[kind]
  const title = summary(signal)
  const label =
    kind === 'question'
      ? 'Reply'
      : kind === 'review'
        ? 'Review'
        : kind === 'blocked'
          ? 'View details'
          : 'Open chat'
  const { dismiss, hold } = alerts
  const interacting = hover || focused
  useLayoutEffect(() => {
    hold(key, interacting)
  }, [key, interacting, hold])
  useEffect(() => {
    if (hover || focused) return
    const timer = window.setTimeout(() => dismiss(key), 10000)
    return () => window.clearTimeout(timer)
  }, [hover, focused, key])
  function close() {
    dismiss(key)
    if (focused && before.current?.isConnected) before.current.focus({ preventScroll: true })
  }
  // No automatic focus. The same actions are always available in Team inbox.
  return createPortal(
    <aside
      className="team-toast"
      aria-label="Team notification"
      data-kind={kind}
      onPointerEnter={() => pointer(true)}
      onPointerLeave={() => pointer(false)}
      onFocus={(e) => {
        if (e.relatedTarget instanceof HTMLElement && !e.currentTarget.contains(e.relatedTarget))
          before.current = e.relatedTarget
        focus(true)
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) focus(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          close()
        }
      }}
    >
      <div className="alert-mark">
        <Icon aria-hidden size={17} />
      </div>
      <div className="min-w-0">
        <div>
          <span className="alert-context">{channelName(signal.post)}</span>
          <strong>{title}</strong>
          {alerts.options.preview && <p className="line-clamp-2">“{excerpt(signal.detail)}”</p>}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <Button size="xs" variant="secondary" onClick={() => open(signal)}>
            {label}
            <ArrowUpRight />
          </Button>
          {alerts.more > 0 && (
            <Button variant="ghost" size="xs" onClick={history}>
              +{alerts.more} more
            </Button>
          )}
          <Button
            className="ml-auto"
            size="icon-xs"
            variant="ghost"
            title="Mute thread"
            aria-label="Mute thread"
            onClick={() => {
              alerts.mute(thread(signal))
              close()
            }}
          >
            <BellOff />
          </Button>
        </div>
      </div>
      <Button
        size="icon-xs"
        variant="ghost"
        title="Dismiss"
        aria-label="Dismiss notification"
        onClick={close}
      >
        <X />
      </Button>
    </aside>,
    document.body,
  )
}
