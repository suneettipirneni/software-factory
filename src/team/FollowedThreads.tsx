import { useState } from 'react'
import { Bell, BellOff, CheckCheck } from 'lucide-react'
import { Button, Pressable } from '@/components/ui/button'
import { Dialog } from '../ui'
import type { Inbox } from './Inbox'
import type { FollowedThread } from './following'

const order = { unread: 0, 'caught-up': 1, resolved: 2, archived: 2 }
function latest(thread: FollowedThread) {
  return (thread.latest ?? thread.root).created
}

export function ThreadList({
  inbox,
  close,
  query = '',
}: {
  inbox: Inbox
  close: () => void
  query?: string
}) {
  const threads = [...inbox.following.values()]
    .filter(({ root, latest, unread }) =>
      [
        root.channel,
        root.author,
        root.body,
        latest?.author,
        latest?.body,
        unread[0]?.author,
        unread[0]?.body,
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => order[a.state] - order[b.state] || latest(b) - latest(a))
  return (
    <div className="followed-threads">
      {!threads.length && (
        <p role="status" className="p-3 text-sm text-muted-foreground">
          {query ? 'No matching threads.' : 'Follow a message in Team to track replies here.'}
        </p>
      )}
      {threads.map(({ root, state, unread, latest }) => {
        const reply = unread[0] ?? latest
        return (
          <div
            key={root.id}
            data-state={state}
            className="flex items-center gap-1 border-b pr-2 last:border-0"
          >
            <Pressable
              className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-1 px-3 py-2.5 text-left hover:bg-accent focus-visible:outline-offset-[-2px]"
              onClick={() => {
                inbox.visit({ channel: root.channel, parent: root.id, focus: reply?.id })
                close()
              }}
            >
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="truncate">
                  #{root.channel} · {root.author}
                </span>
                <span className="thread-status ml-auto shrink-0">
                  {state === 'unread'
                    ? unread.length + ' unread'
                    : state === 'caught-up'
                      ? 'Caught up'
                      : state === 'resolved'
                        ? 'Resolved'
                        : 'Archived'}
                </span>
              </span>
              <span className="inbox-subject text-[13px] font-medium">
                {root.work?.title || root.body}
              </span>
              {reply && (
                <span className="inbox-subject text-xs text-muted-foreground">
                  {reply.author} · {reply.body}
                </span>
              )}
            </Pressable>
            {unread.length > 0 && (
              <Button
                size="icon-sm"
                variant="ghost"
                title="Mark thread read"
                aria-label={'Mark thread read: ' + (root.work?.title || root.body)}
                onClick={() => inbox.mark(unread)}
              >
                <CheckCheck />
              </Button>
            )}
            <Button
              size="icon-sm"
              variant="ghost"
              title="Unfollow thread"
              aria-label={'Unfollow thread: ' + (root.work?.title || root.body)}
              onClick={() => inbox.follow(root, false)}
            >
              <BellOff />
            </Button>
          </div>
        )
      })}
    </div>
  )
}

export function Following({ inbox }: { inbox: Inbox }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        variant="ghost"
        aria-label={
          inbox.responseCount > 0
            ? 'Threads ' + inbox.responseCount + ' unread · Following'
            : 'Threads ' + inbox.following.size + ' · Following'
        }
        onClick={() => setOpen(true)}
      >
        <Bell /> Threads{' '}
        {inbox.responseCount > 0 ? (
          <span className="unread-count">{inbox.responseCount}</span>
        ) : (
          <small>{inbox.following.size}</small>
        )}
      </Button>
      {open && (
        <Dialog title="Followed threads" close={() => setOpen(false)}>
          <ThreadList inbox={inbox} close={() => setOpen(false)} />
        </Dialog>
      )}
    </>
  )
}
