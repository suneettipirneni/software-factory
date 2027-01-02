import { humanChat } from './humanChat'
import { useProjectWork } from '../production/ProjectWork'
import { sessionCode } from '../../shared/sessionCode.ts'
import type { FrictionItem } from '../workspace/useNotices'
import { useState, useRef, useEffect, useMemo } from 'react'
import { NotificationToast } from '../notifications/NotificationToast'
import { NotificationHistory, NotificationSettings } from '../notifications/NotificationViews'
import { useNotifications } from '../notifications/useNotifications'
import type { Signal } from '../notifications/signals'
import {
  BellOff,
  History,
  Settings2,
  ArrowLeft,
  MessagesSquare,
  CheckCheck,
  ArrowUpRight,
  Search,
  GitBranch,
} from 'lucide-react'
import type { comparisonThreads } from './comparisonThreads'
import { attentionQueue, filterQueue, categories, type Item } from './attention'
import { Input } from '@/components/ui/input'
import { Choice } from '../ui'
import { Button, Pressable } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { TeamPost } from '../../shared/contracts'
import type { Goal } from '../../shared/loops'
import type { Task } from '../tasks/types'
import { stored, persist } from '../workspace/storage'
import {
  buildFeed,
  notices,
  unreadByChannel,
  noticeKey,
  markNotices,
  threadOf,
  type Location,
  type Update,
} from './feed'
import { followedThreads, readOnVisit, threadKey } from './following'
import { discussionLinks } from './discussionQuotes'
import { needsReading } from './channelRead'
import { useFollowing } from './useFollowing'
import { ThreadList } from './FollowedThreads'
import './inbox.css'

export function useInbox(
  repo: string,
  posts: TeamPost[],
  tasks: Task[],
  goals: Goal[],
  issues: FrictionItem[],
  comparisons: ReturnType<typeof comparisonThreads>,
  initial?: { repo: string; location: Location },
) {
  const [read, setRead] = useState(() => stored<string[]>('teamRead', []))
  const latestRead = useRef(read)
  const [place, select] = useState<{ repo: string; location: Location } | undefined>(initial)
  // Ordinary worklog appends replace the comparisons snapshot without
  // adding channel anchors. They leave the underlying inbox feed intact.
  const rooms = comparisons.rooms.size ? comparisons.rooms : undefined
  const rows = useMemo(() => {
    const feed = buildFeed(repo, posts, tasks, goals, issues)
    for (const { anchor } of rooms?.values() ?? []) {
      if (anchor.repo === repo) feed.unshift(anchor)
    }
    return feed
  }, [repo, posts, tasks, goals, issues, rooms])
  const human = useMemo(() => humanChat(repo, posts, tasks, rooms), [repo, posts, tasks, rooms])
  const relays = useMemo(() => discussionLinks(repo, rows, tasks), [repo, rows, tasks])
  const updates = useMemo(() => notices(rows).filter((p) => !relays.echoes.has(p)), [rows, relays])
  const actions = attentionQueue(repo, rows, tasks, goals)
  const seen = useMemo(() => new Set(read), [read])
  const unread = useMemo(() => updates.filter((p) => !seen.has(noticeKey(p))), [updates, seen])
  const channelUnread = useMemo(() => unreadByChannel(unread), [unread])
  const { ids, follow } = useFollowing(repo)
  const following = useMemo(
    () => followedThreads(repo, rows, ids, unread),
    [repo, rows, ids, unread],
  )
  const responses = [...following.values()].flatMap((t) => t.unread)
  function mark(items: Update[]) {
    const next = items.filter((p) => p.repo === repo && !seen.has(noticeKey(p)))
    if (!next.length) return
    const keys = markNotices(latestRead.current, next)
    latestRead.current = keys
    setRead(keys)
    persist('teamRead', keys)
  }
  function visit(location: Location, project = repo) {
    if (project === repo && location.parent && !location.focus) {
      const first = following.get(threadKey(location.channel, location.parent))?.unread[0]
      if (first) location = { ...location, focus: first.id }
    }
    select({ repo: project, location })
    if (project === repo) {
      const candidates = readOnVisit(unread, location, following)
      mark(location.parent ? candidates : candidates.filter((p) => !needsReading(p)))
    }
  }
  return {
    human,
    comparisons,
    following,
    follow,
    responseCount: responses.length,
    repo,
    rows,
    relays,
    updates,
    actions,
    unread,
    channelUnread,
    mark,
    visit,
    location: place?.repo === repo ? place.location : undefined,
  }
}
export type Inbox = ReturnType<typeof useInbox>

type InboxProps = { inbox: Inbox; openTeam: () => void; viewFixes?: () => void }
export function TeamInbox(props: InboxProps) {
  return <ProjectInbox key={props.inbox.repo} {...props} />
}
const modes = ['Needs you', 'Unread', 'Following', 'All'] as const
type Mode = (typeof modes)[number]
function ProjectInbox({ inbox, openTeam, viewFixes }: InboxProps) {
  const { openItem, desk } = useProjectWork()
  const { unread, updates, visit, actions } = inbox
  const [open, toggle] = useState(false)
  const [panel, view] = useState<'inbox' | 'history' | 'settings'>('inbox')
  const alerts = useNotifications(
    inbox,
    open,
    !desk.project || !!desk.data || desk.phase === 'error',
  )
  const quiet = alerts.paused || alerts.options.level === 'off'
  const AlertsIcon = quiet ? BellOff : Settings2
  const back = useRef<HTMLButtonElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        e.altKey &&
        e.shiftKey &&
        e.code === 'KeyN' &&
        !e.repeat &&
        !e.defaultPrevented &&
        !e.isComposing &&
        !document.querySelector('[aria-modal=true]')
      ) {
        e.preventDefault()
        toggle(true)
        view('history')
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
  useEffect(() => {
    if (!open) return
    if (panel !== 'inbox') back.current?.focus()
    else trigger.current?.focus()
  }, [panel, open])
  const [mode, select] = useState<Mode>('All')
  const [query, search] = useState('')
  const [category, filter] = useState('All types')
  const [limit, more] = useState(40)
  const unseen = new Set(unread)
  const byPost = new Map(actions.map((a) => [a.post, a]))
  const activity = new Set(updates)
  // A review is independent of the source message's read state. Multiple
  // comparisons can share that message and still require separate decisions.
  const reviews: Item[] = inbox.comparisons.requests.map((request) => ({
    post: request.post,
    comparison: request,
    action: {
      post: request.post,
      kind: request.failed ? 'Failure' : 'Decision',
      priority: request.failed ? 'High' : 'Normal',
      reason: request.label + ' · ' + request.detail,
    },
  }))
  const count = actions.length + reviews.length
  const sources = {
    'Needs you': actions.map((a) => a.post),
    Unread: unread,
    Following: [],
    All: [
      ...unread,
      ...actions.map((a) => a.post).filter((p) => !activity.has(p)),
      ...updates.filter((p) => !unseen.has(p)),
    ],
  }
  const includeReviews = (name: Mode) => name === 'Needs you' || name === 'All'
  const items = filterQueue(
    open
      ? [
          ...(includeReviews(mode) ? reviews : []),
          ...sources[mode].map((post) => ({ post, action: byPost.get(post) })),
        ]
      : [],
    query,
    mode === 'Needs you' ? category : 'All types',
  )
  function show(next: Mode) {
    select(next)
    filter('All types')
    more(40)
  }
  function changeOpen(value: boolean) {
    if (value) {
      view('inbox')
      show(count ? 'Needs you' : 'All')
      search('')
    }
    toggle(value)
  }
  function openSignal(signal: Signal) {
    alerts.dismiss(signal.key)
    const { request, post } = signal
    if (inbox.comparisons.rooms.get(post.channel)?.anchor === post) return jump(post)
    if (request && !request.question) {
      toggle(false)
      openItem(request.decision)
    } else if ((post.channel.startsWith('@') || inbox.relays.inline.has(post)) && !request) {
      visit({ channel: post.channel, focus: post.id })
      inbox.mark([post])
      toggle(false)
      openTeam()
    } else jump(post)
  }
  function jump(p: Update) {
    if (inbox.comparisons.rooms.get(p.channel)?.anchor === p) {
      visit({ channel: p.channel })
      toggle(false)
      openTeam()
      return
    }
    const target = threadOf(p)
    const root = inbox.rows.find((row) => row.channel === p.channel && row.id === target.parent)
    visit(
      root
        ? { ...target, focus: p.parent ? p.id : undefined }
        : { channel: p.channel, parent: p.id },
    )
    toggle(false)
    openTeam()
  }
  function renderInbox() {
    return (
      <>
        <div className="inbox-controls">
          <div className="flex gap-1" role="group" aria-label="Inbox view">
            {modes.map((name) => (
              <Button
                key={name}
                size="xs"
                variant={mode === name ? 'secondary' : 'ghost'}
                aria-pressed={mode === name}
                onClick={() => show(name)}
              >
                {name}
                <span className="font-mono text-xs text-muted-foreground">
                  {name === 'Following'
                    ? inbox.responseCount
                    : sources[name].length + (includeReviews(name) ? reviews.length : 0)}
                </span>
              </Button>
            ))}
          </div>
          <div className="flex min-w-0 gap-1">
            <label className="relative min-w-0 flex-1">
              <Search className="absolute top-2 left-2 size-3.5 text-muted-foreground" />
              <Input
                type="search"
                className="h-8 pl-7"
                aria-label="Search inbox"
                placeholder="Search inbox"
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  more(40)
                }}
              />
            </label>
            {mode === 'Needs you' && (
              <Choice
                label="Action type"
                value={category}
                options={[...categories]}
                onChange={(v) => {
                  filter(v)
                  more(40)
                }}
              />
            )}
          </div>
        </div>
        {mode === 'Following' ? (
          <ThreadList
            inbox={inbox}
            query={query}
            close={() => {
              toggle(false)
              openTeam()
            }}
          />
        ) : (
          <div className="inbox-items" key={mode + category + query}>
            {!items.length && (
              <p role="status">
                {query || category !== 'All types'
                  ? 'No matches in this view.'
                  : mode === 'Needs you'
                    ? 'No decisions or blockers need your attention.'
                    : mode === 'Unread'
                      ? 'All caught up.'
                      : 'No team activity in this project.'}
              </p>
            )}
            {items.slice(0, limit).map(({ post: p, action, comparison }) => (
              <Pressable
                key={comparison ? 'comparison-' + comparison.id : p.id}
                data-unread={!comparison && unseen.has(p)}
                onClick={() => {
                  if (
                    !comparison ||
                    comparison.question ||
                    inbox.comparisons.rooms.get(p.channel)?.anchor === p
                  )
                    return jump(p)
                  toggle(false)
                  openItem(comparison.decision)
                }}
              >
                <div>
                  {!comparison && unseen.has(p) && <span className="sr-only">Unread</span>}
                  <strong>{comparison ? 'Compare builds' : p.author}</strong>
                  <span
                    className="inbox-channel truncate"
                    title={p.channel.startsWith('@') ? p.channel : '#' + p.channel}
                  >
                    {p.channel.startsWith('@') ? 'Direct message' : '#' + p.channel}
                  </span>
                  {action ? (
                    <span data-priority={action.priority}>
                      {action.priority} · {action.kind}
                    </span>
                  ) : p.reply?.type === 'note' ? (
                    <span data-note={p.reply.update.kind}>{p.reply.update.kind}</span>
                  ) : (
                    p.phase && <span data-work={p.phase}>{p.phase}</span>
                  )}
                </div>
                <span className="inbox-subject" title={comparison?.title ?? p.work?.title}>
                  {!comparison && p.task !== undefined && (
                    <span className="font-mono text-xs text-muted-foreground">
                      {sessionCode(p.task)}{' '}
                    </span>
                  )}
                  {comparison?.title || p.work?.title || p.body}
                </span>
                {action && <span className="inbox-reason">{action.reason}</span>}
              </Pressable>
            ))}
            {items.length > limit && (
              <Button size="xs" variant="ghost" onClick={() => more(limit + 40)}>
                Show more
              </Button>
            )}
          </div>
        )}
      </>
    )
  }
  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <NotificationToast
        alerts={alerts}
        open={openSignal}
        history={() => {
          toggle(true)
          view('history')
        }}
      />
      <PopoverTrigger asChild>
        <Button
          title="Team inbox"
          aria-label="Team inbox"
          aria-keyshortcuts="Alt+Shift+N"
          size="icon"
          variant="ghost"
          className={unread.length || count ? 'attention' : ''}
          aria-description={
            count +
            ' need attention, ' +
            unread.length +
            ' unread' +
            (quiet ? ', notifications quiet' : '')
          }
        >
          <MessagesSquare />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={8} className="team-inbox">
        <header>
          {panel !== 'inbox' && (
            <Button
              ref={back}
              title="Back to inbox"
              aria-label="Back to inbox"
              size="icon-xs"
              variant="ghost"
              onClick={() => view('inbox')}
            >
              <ArrowLeft />
            </Button>
          )}
          <strong>
            {panel === 'settings'
              ? 'Notification settings'
              : panel === 'history'
                ? 'Recent notifications'
                : 'Team inbox'}
          </strong>
          <span className="alert-project truncate" title={inbox.repo}>
            {inbox.repo}
          </span>
          <div className="alert-buttons">
            {panel === 'inbox' && viewFixes && (
              <Button
                aria-label="Project fixes from inbox"
                size="xs"
                variant="outline"
                onClick={() => {
                  toggle(false)
                  viewFixes()
                }}
              >
                <GitBranch />
                <span className="alert-fixes">Project fixes</span>
              </Button>
            )}
            {panel !== 'history' && (
              <Button
                ref={trigger}
                size="icon-xs"
                variant="ghost"
                title="Recent notifications (Alt+Shift+N)"
                aria-label="Recent notifications"
                onClick={() => view('history')}
              >
                <History />
              </Button>
            )}
            {panel !== 'settings' && (
              <Button
                size="icon-xs"
                variant="ghost"
                title="Notification settings"
                aria-label="Notification settings"
                onClick={() => view('settings')}
              >
                <AlertsIcon />
              </Button>
            )}
            {panel !== 'settings' && (
              <Button
                size="icon-xs"
                variant="ghost"
                title="Mark all read"
                disabled={!unread.length}
                onClick={() => inbox.mark(unread)}
              >
                <CheckCheck />
              </Button>
            )}
          </div>
        </header>
        {panel === 'settings' ? (
          <NotificationSettings rows={inbox.rows} alerts={alerts} />
        ) : panel === 'history' ? (
          <NotificationHistory alerts={alerts} open={openSignal} jump={jump} mark={inbox.mark} />
        ) : (
          renderInbox()
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            toggle(false)
            openTeam()
          }}
        >
          Open Team <ArrowUpRight />
        </Button>
      </PopoverContent>
    </Popover>
  )
}
