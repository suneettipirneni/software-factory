import { Bookmark } from 'lucide-react'
import { useState, useSyncExternalStore, useMemo } from 'react'
import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { Button, Pressable } from '@/components/ui/button'
import {
  Sheet,
  SheetHeader,
  SheetTitle,
  SheetContent,
  SheetDescription,
} from '@/components/ui/sheet'
import { headers, workspaceId, connected } from '../workspace/storage'
import { BookmarkButton } from '@/components/ui/bookmark-button'
import type { Update, Location } from './feed'
import './catchUp.css'

function subscribe(update: () => void) {
  window.addEventListener('storage', update)
  window.addEventListener('factory-local-list', update)
  return () => {
    window.removeEventListener('storage', update)
    window.removeEventListener('factory-local-list', update)
  }
}
function decode(raw: string) {
  try {
    const list: unknown = JSON.parse(raw)
    if (Array.isArray(list)) return new Set(list.filter((v): v is string => typeof v === 'string'))
  } catch {}
  return new Set<string>()
}
export function useLocalList(repo: string, kind: 'favorites' | 'later') {
  const key = JSON.stringify([
    'factory.' + kind,
    connected ? headers['X-Factory-Root'] : 'offline',
    workspaceId,
    repo,
  ])
  const read = () => {
    try {
      return localStorage.getItem(key) ?? '[]'
    } catch {
      return '[]'
    }
  }
  const raw = useSyncExternalStore(subscribe, read)
  const items = useMemo(() => decode(raw), [raw])
  function toggle(id: string) {
    const next = decode(read())
    const add = !items.has(id)
    if (add) next.add(id)
    else next.delete(id)
    try {
      localStorage.setItem(key, JSON.stringify([...next]))
      window.dispatchEvent(new Event('factory-local-list'))
    } catch {
      toast.error('Unable to update this list on this device.')
    }
  }
  return { items, toggle }
}
function key(p: Update) {
  return JSON.stringify([p.channel, p.id])
}
type List = ReturnType<typeof useLocalList>
export function SaveMessage({ post, list }: { post: Update; list: List }) {
  const id = key(post),
    saved = list.items.has(id)
  return <BookmarkButton saved={saved} toggle={() => list.toggle(id)} />
}
export function CatchUp({
  list,
  posts,
  visit,
  room,
}: {
  list: List
  posts: Update[]
  visit: (location: Location) => void
  room: (name: string) => string
}) {
  const [view, open] = useState(false)
  const saved = useMemo(() => {
    if (!list.items.size) return []
    const index = new Map(posts.map((p) => [key(p), p]))
    return [...list.items].reverse().flatMap((k) => index.get(k) ?? [])
  }, [posts, list.items])
  function jump(post: Update, parent?: string) {
    open(false)
    visit({ channel: post.channel, parent, focus: post.id })
  }
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => open(true)}>
        <Bookmark /> Later {saved.length > 0 && <small className="ml-auto">{saved.length}</small>}
      </Button>
      <Sheet open={view} onOpenChange={open}>
        <SheetContent className="catch-up">
          <SheetHeader>
            <SheetTitle>Later</SheetTitle>
            <SheetDescription>Saved on this device. Only you see this list.</SheetDescription>
          </SheetHeader>
          <div className="catch-items">
            {saved.length ? (
              saved.map((post) => (
                <div key={key(post)}>
                  <Pressable onClick={() => jump(post, post.parent)}>
                    <small>{room(post.channel)}</small>
                    <strong>{post.author}</strong>
                    <span>{post.body}</span>
                  </Pressable>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="Mark done"
                    aria-label="Mark done"
                    onClick={() => list.toggle(key(post))}
                  >
                    <Check />
                  </Button>
                </div>
              ))
            ) : (
              <p>Choose Save for later on a message to keep it here.</p>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
