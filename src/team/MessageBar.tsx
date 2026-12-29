import { useLayoutEffect, useRef, type RefObject } from 'react'
import {
  Bold,
  Italic,
  Code,
  SquareCode,
  Quote,
  Plus,
  Check,
  Send,
  MessagesSquare,
  Eye,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Spinner } from '@/components/ui/spinner'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { MessageResponse } from '@/components/ai-elements/message'
import { formatDraft, type Format, type Selection } from './formatDraft'

const options = [
  ['bold', 'Bold', Bold, 'B'],
  ['italic', 'Italic', Italic, 'I'],
  ['code', 'Inline code', Code, 'E'],
  ['block', 'Code block', SquareCode, ''],
  ['quote', 'Quote', Quote, ''],
] as const
const preview = { img: () => null }
type Props = {
  direct?: boolean
  blocked?: boolean
  composer: RefObject<HTMLTextAreaElement | null>
  draft: string
  edit: (body: string) => boolean
  send: () => void
  back?: () => void
  discuss?: () => void
  placeholder: string
  guiding: boolean
  compact: boolean
  orphan: boolean
  status: 'posting' | 'retry' | 'saved' | 'ready'
}

export function MessageBar({
  direct,
  blocked,
  composer,
  draft,
  edit,
  send,
  back,
  discuss,
  placeholder,
  guiding,
  compact,
  orphan,
  status,
}: Props) {
  const locked = status === 'posting' || status === 'retry'
  const selection = useRef<Selection | null>(null)
  // Keyed by destination. Only restore the selection if this exact edit landed.
  useLayoutEffect(() => {
    const next = selection.current
    selection.current = null
    if (next && next.body === draft && !locked) {
      composer.current?.focus({ preventScroll: true })
      composer.current?.setSelectionRange(next.start, next.end)
    }
  }, [composer, draft, locked])
  function format(kind: Format) {
    const field = composer.current
    if (!field || locked || field.value !== draft) return
    const next = formatDraft(
      { body: draft, start: field.selectionStart, end: field.selectionEnd },
      kind,
    )
    if (next.phase === 'too-long') toast.error('Formatting would exceed 9,000 characters.')
    if (next.phase === 'ready' && edit(next.body)) selection.current = next
  }
  const saving = status === 'posting'
  const saved = status === 'saved'
  return (
    <div className="team-write">
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Message tools"
            aria-label="Message tools"
            disabled={locked}
          >
            <Plus />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          className="w-48"
          onCloseAutoFocus={(event) => {
            if (document.activeElement === composer.current) event.preventDefault()
          }}
        >
          {compact && discuss && (
            <>
              <DropdownMenuItem onSelect={discuss}>
                <MessagesSquare />
                Start discussion
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          {options.map(([kind, label, Icon, shortcut]) => (
            <DropdownMenuItem key={kind} onSelect={() => format(kind)}>
              <Icon />
              {label}
              {shortcut && (
                <kbd className="ml-auto text-xs text-muted-foreground">
                  {navigator.platform.includes('Mac') ? '⌘' : 'Ctrl+'}
                  {shortcut}
                </kbd>
              )}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <p className="px-2 py-1 text-xs text-muted-foreground">
            Enter posts · ⇧ Enter adds a line
          </p>
        </DropdownMenuContent>
      </DropdownMenu>
      <Textarea
        ref={composer}
        rows={1}
        aria-label="Team message"
        readOnly={locked}
        aria-busy={saving}
        value={draft}
        onChange={(event) => edit(event.target.value)}
        maxLength={9000}
        placeholder={placeholder}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape' && back) {
            event.preventDefault()
            back()
          }
          if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) {
            const option = options.find(([, , , key]) => key && key === event.key.toUpperCase())
            if (option) {
              event.preventDefault()
              format(option[0])
            }
          }
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            if (!locked && !blocked) send()
          }
        }}
      />
      {draft.trim() && !locked && (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Preview message"
              title="Preview message"
            >
              <Eye />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="end"
            collisionPadding={8}
            aria-label="Message preview"
            className="w-[min(32rem,calc(100vw-16px))] max-h-[min(45dvh,var(--radix-popover-content-available-height))] overflow-auto wrap-anywhere"
          >
            <div tabIndex={0}>
              <MessageResponse components={preview} mode="static">
                {draft.trim()}
              </MessageResponse>
            </div>
          </PopoverContent>
        </Popover>
      )}
      {!compact && !direct && (
        <Button size="sm" variant="ghost" disabled={!discuss} onClick={discuss}>
          <MessagesSquare />
          Start discussion
        </Button>
      )}
      <span role="status" className="sr-only">
        {saving ? 'Saving message' : saved ? 'Message saved' : ''}
      </span>
      <Button
        size="sm"
        className="team-post"
        data-saved={saved || undefined}
        title={
          direct
            ? 'Send to agent (Enter)'
            : guiding
              ? 'Guide the next turn'
              : 'Post a message locally (Enter)'
        }
        disabled={!draft.trim() || orphan || locked || blocked}
        onClick={send}
      >
        {saving ? (
          <Spinner aria-hidden className="motion-reduce:animate-none" />
        ) : saved ? (
          <Check />
        ) : (
          <Send />
        )}
        {saving ? 'Saving' : saved ? 'Saved' : direct ? 'Send' : 'Post'}
      </Button>
    </div>
  )
}
