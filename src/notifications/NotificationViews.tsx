import { Bell, BellOff, CheckCheck, Moon, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { MessageTime } from '../team/MessageTime'
import type { Update } from '../team/feed'
import { threadKey } from '../team/following'
import { channelName, excerpt, summary, titles, type Signal } from './signals'
import type { Notifications } from './useNotifications'
import { icons } from './NotificationToast'

type HistoryProps = {
  alerts: Notifications
  jump: (p: Update) => void
  open: (s: Signal) => void
  mark: (posts: Update[]) => void
}
export function NotificationHistory({ alerts, jump, open, mark }: HistoryProps) {
  const rows = alerts.history()
  return (
    <div className="alert-log" aria-label="Recent notifications" role="region">
      {!rows.length && (
        <p className="py-6 text-center text-muted-foreground">
          No notifications for this project yet.
        </p>
      )}
      {rows.map(({ entry, post, live, question }) => {
        const Icon = icons[entry.kind]
        const id = threadKey(post.channel, post.parent ?? post.id)
        const muted = alerts.options.muted.includes(id)
        const Mute = muted ? Bell : BellOff
        const subject = live
          ? summary(live)
          : question
            ? 'Question answered'
            : titles[entry.kind] + ' · Earlier'
        return (
          <div
            key={entry.key}
            data-kind={entry.kind}
            data-unread={!!live?.unread}
            className="alert-line"
          >
            <button
              type="button"
              className="alert-open"
              onClick={() => (live ? open(live) : jump(post))}
            >
              <span className="alert-mark">
                <Icon size={16} />
              </span>
              <span className="grid min-w-0 gap-1">
                <span className="alert-context flex items-center gap-2">
                  {live?.unread && (
                    <span className="alert-dot">
                      <span className="sr-only">Unread</span>
                    </span>
                  )}
                  <span className="truncate">{channelName(post)}</span>
                  <MessageTime timestamp={new Date(entry.at)} />
                </span>
                <strong>{subject}</strong>
                <span className="line-clamp-2 wrap-anywhere text-muted-foreground">
                  {excerpt(
                    live?.detail ??
                      question ??
                      post.work?.title ??
                      'Open the conversation for context.',
                  )}
                </span>
              </span>
            </button>
            <div className="flex flex-col gap-1 py-2 pr-2">
              {live?.unread && (
                <Button
                  size="icon-xs"
                  variant="ghost"
                  title="Mark read"
                  aria-label={'Mark read · ' + subject}
                  onClick={() => mark([post])}
                >
                  <CheckCheck />
                </Button>
              )}
              <Button
                size="icon-xs"
                variant="ghost"
                title={muted ? 'Unmute thread' : 'Mute thread'}
                aria-label={(muted ? 'Unmute thread' : 'Mute thread') + ' · ' + subject}
                aria-pressed={muted}
                onClick={() => alerts.mute(id)}
              >
                <Mute />
              </Button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
const levels = [
  [
    'important',
    'Important',
    'Questions, blockers, reviews, direct messages, answers and followed threads',
  ],
  ['all', 'All activity', 'Also show channel replies and team progress'],
  ['off', 'Off', 'Keep updates in your inbox without pop-ups'],
] as const

export function NotificationSettings({ alerts, rows }: { alerts: Notifications; rows: Update[] }) {
  const { options, change, paused } = alerts
  const threads = new Map(rows.filter((r) => !r.parent).map((r) => [threadKey(r.channel, r.id), r]))
  return (
    <div className="alert-settings grid gap-4 p-3">
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-medium">Show toasts for this project</legend>
        {levels.map(([level, name, detail]) => (
          <label key={level} className="flex cursor-pointer items-start gap-2 rounded-md">
            <input
              className="mt-1 accent-primary"
              type="radio"
              name="notification-level"
              checked={level === options.level}
              onChange={() => change({ level })}
            />
            <span>
              {name}
              <span className="block text-xs text-muted-foreground">{detail}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="flex items-center justify-between gap-4">
        <span>
          Toast previews
          <span className="block text-xs text-muted-foreground">Include a snippet in toasts</span>
        </span>
        <Switch
          checked={options.preview}
          aria-label="Toast previews"
          onCheckedChange={(preview) => change({ preview })}
        />
      </label>
      {options.level !== 'off' && (
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <Moon size={15} aria-hidden />
          {paused ? (
            <>
              <span role="status">
                Paused until <MessageTime timestamp={new Date(options.pausedUntil)} />
              </span>
              <Button
                className="ml-auto"
                variant="outline"
                size="xs"
                onClick={() => change({ pausedUntil: 0 })}
              >
                Resume
              </Button>
            </>
          ) : (
            <>
              <span className="mr-auto">Pause for</span>
              {[30, 60, 240].map((m) => (
                <Button
                  key={m}
                  variant="outline"
                  size="xs"
                  onClick={() => change({ pausedUntil: Date.now() + m * 60000 })}
                >
                  {m < 60 ? '30 min' : m / 60 + ' hr'}
                </Button>
              ))}
            </>
          )}
        </div>
      )}
      {options.muted.length > 0 && (
        <div className="grid min-w-0 grid-cols-1 gap-1 border-t pt-3">
          <strong>Muted threads</strong>
          {options.muted.map((key) => {
            const row = threads.get(key)
            const person = row?.channel.startsWith('@')
              ? rows.find(
                  (post) =>
                    post.channel === row.channel &&
                    post.author !== 'You' &&
                    post.author !== 'Factory',
                )?.author
              : undefined
            const context = row
              ? [
                  person ?? channelName(row),
                  options.preview ? excerpt(row.body) : new Date(row.created).toLocaleString(),
                ].join(' · ')
              : 'Unavailable thread'
            return (
              <div key={key} className="flex min-w-0 items-center justify-between gap-2">
                <span className="truncate text-muted-foreground">{context}</span>
                <Button
                  aria-label={'Unmute · ' + context}
                  variant="ghost"
                  size="xs"
                  onClick={() => alerts.mute(key)}
                >
                  <Undo2 />
                  Unmute
                </Button>
              </div>
            )
          })}
        </div>
      )}
      <div className="hidden flex-wrap justify-between gap-1 border-t pt-3 text-xs sm:flex">
        Recent notifications <kbd className="text-muted-foreground">Alt + Shift + N</kbd>
      </div>
      <p className="text-xs text-muted-foreground">
        {alerts.limited
          ? 'Browser storage is unavailable. Changes may only last for this visit.'
          : 'Settings apply to this project in this browser. Muting keeps unread messages in your inbox.'}
      </p>
    </div>
  )
}
