import { WorkPicker, WorkMessage } from './WorkCards'
import { resolveLinks, type WorkIndex } from './workLinks'
import { EmojiPicker } from './EmojiPicker'
import { RecipientPicker } from './RecipientPicker'
import type { RecordItem } from '../../shared/contracts'
import type { Selection } from './formatDraft'
import { useState, type RefObject } from 'react'
import { useMessageEditor } from './useMessageEditor'
import type { Catalog } from './completions'
import {
  Bold,
  List,
  ListOrdered,
  Strikethrough,
  CaseSensitive,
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
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

const options = [
  ['bold', 'Bold', Bold, 'B'],
  ['italic', 'Italic', Italic, 'I'],
  ['strike', 'Strikethrough', Strikethrough, ''],
  ['bullet', 'Bulleted list', List, ''],
  ['number', 'Numbered list', ListOrdered, ''],
  ['code', 'Inline code', Code, 'E'],
  ['block', 'Code block', SquareCode, ''],
  ['quote', 'Quote', Quote, ''],
] as const
type Props = {
  workLinks: WorkIndex
  recipients?: { repo: string; agents: RecordItem[] }
  holdSend: boolean
  goalAction?: { kind: 'resume' | 'stop' | 'proposal' | 'steer'; send: () => void }
  ask?: () => void
  postOnly?: boolean
  automatic?: { queued: boolean; name: string; send: () => void }
  teamAction?: string
  memoryList?: boolean
  direct?: 'queue' | 'send'
  blocked?: boolean
  catalog: Catalog
  composer: RefObject<HTMLDivElement | null>
  draft: string
  edit: (body: string) => boolean
  send: () => void
  back?: () => void
  discuss?: () => void
  placeholder: string
  compact: boolean
  orphan: boolean
  status: 'posting' | 'retry' | 'saved' | 'ready'
}

// Radix restores trigger focus after the exit animation. Leave a newer
// selection alone if the operator already moved to the editor or another menu.
function preserveNewFocus(event: Event) {
  const active = document.activeElement
  if (
    active &&
    active !== document.body &&
    event.target instanceof HTMLElement &&
    !event.target.contains(active)
  ) {
    event.preventDefault()
  }
}

export function MessageBar({
  workLinks,
  teamAction,
  memoryList,
  direct,
  recipients,
  holdSend,
  goalAction,
  ask,
  postOnly,
  automatic,
  blocked,
  composer,
  catalog,
  draft,
  edit,
  send,
  back,
  discuss,
  placeholder,
  compact,
  orphan,
  status,
}: Props) {
  const [formatting, setFormatting] = useState(true)
  const locked = status === 'posting' || status === 'retry'
  const saving = status === 'posting'
  const saved = status === 'saved'
  // The menu takes focus away from Slate, which can collapse the DOM selection.
  const [tools, setTools] = useState<{ phase: 'closed' } | { phase: 'open'; target: Selection }>({
    phase: 'closed',
  })
  const { input, format, replace, selection } = useMessageEditor({
    composer,
    catalog: { ...catalog, work: workLinks },
    draft,
    edit,
    send: () => {
      // The goal banner owns the sole primary action while it is visible.
      if (goalAction) return goalAction.send()
      if (!blocked && !holdSend) (ask ?? automatic?.send ?? send)()
    },
    back,
    locked,
    saving,
    placeholder,
  })
  return (
    <div className="team-write">
      {formatting && (
        <div role="group" aria-label="Text formatting" className="team-format">
          {options.map(([kind, label, Icon]) => (
            <Button
              key={kind}
              variant="ghost"
              size="icon-xs"
              title={label}
              aria-label={label}
              disabled={locked}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => format(kind)}
            >
              <Icon />
            </Button>
          ))}
        </div>
      )}
      {input}
      <DropdownMenu
        modal={false}
        key={locked ? 'locked' : 'editing'}
        onOpenChange={(open) =>
          setTools(open ? { phase: 'open', target: selection() } : { phase: 'closed' })
        }
      >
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
          onCloseAutoFocus={preserveNewFocus}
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
            <DropdownMenuItem
              key={kind}
              onSelect={() => {
                if (tools.phase === 'open') format(kind, tools.target)
              }}
            >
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
            {goalAction?.kind === 'stop'
              ? 'Enter stops work'
              : goalAction?.kind === 'resume'
                ? 'Enter replies and resumes'
                : goalAction?.kind === 'steer'
                  ? 'Enter updates the brief'
                  : goalAction
                    ? 'Enter replies to the proposal'
                    : holdSend
                      ? 'Post only skips an agent reply'
                      : ask
                        ? 'Enter asks'
                        : automatic || direct
                          ? 'Enter sends'
                          : 'Enter posts'}{' '}
            · ⇧ Enter adds a line
          </p>
        </DropdownMenuContent>
      </DropdownMenu>
      {recipients && !locked && (
        <RecipientPicker
          {...recipients}
          draft={draft}
          apply={(body) => replace({ body, start: body.length, end: body.length })}
        />
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        title="Formatting"
        aria-label="Formatting"
        aria-pressed={formatting}
        disabled={locked}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setFormatting(!formatting)}
      >
        <CaseSensitive />
      </Button>
      {!locked && <WorkPicker index={workLinks} selection={selection} replace={replace} />}
      {!locked && <EmojiPicker selection={selection} replace={replace} />}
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
            onCloseAutoFocus={preserveNewFocus}
            className="w-[min(32rem,calc(100vw-16px))] max-h-[min(45dvh,var(--radix-popover-content-available-height))] overflow-auto wrap-anywhere"
          >
            <div tabIndex={0}>
              <WorkMessage
                references={resolveLinks(workLinks, draft.trim(), [], 'markdown')}
                mode="static"
              >
                {draft.trim()}
              </WorkMessage>
            </div>
          </PopoverContent>
        </Popover>
      )}
      <span className="team-write-space" />
      {!direct && !goalAction && (
        <Button
          className="team-discuss"
          size="sm"
          variant="ghost"
          title="Start discussion"
          aria-label="Start discussion"
          disabled={!discuss}
          onClick={discuss}
        >
          <MessagesSquare />
          Start discussion
        </Button>
      )}
      <span role="status" className="sr-only">
        {saving ? 'Saving message' : saved ? 'Message saved' : ''}
      </span>
      {!goalAction && (
        <Button
          size="sm"
          variant={postOnly || automatic ? 'ghost' : 'default'}
          className="team-post"
          data-saved={saved || undefined}
          title={
            teamAction
              ? teamAction + ' (Enter)'
              : memoryList
                ? 'Show saved notes locally (Enter)'
                : automatic || ask || holdSend
                  ? 'Post without an agent reply'
                  : direct
                    ? direct === 'queue'
                      ? 'Queue for agent (Enter)'
                      : 'Send to agent (Enter)'
                    : 'Post a message locally (Enter)'
          }
          disabled={!draft.trim() || orphan || locked || blocked}
          onClick={send}
        >
          {saving ? (
            <Spinner aria-hidden className="motion-reduce:animate-none" />
          ) : saved ? (
            <Check />
          ) : !automatic && !postOnly ? (
            <Send />
          ) : null}
          {saving
            ? 'Saving'
            : saved
              ? 'Saved'
              : (teamAction ??
                (memoryList
                  ? 'Show notes'
                  : direct === 'queue'
                    ? 'Queue'
                    : direct
                      ? 'Send'
                      : postOnly
                        ? 'Post only'
                        : 'Post'))}
        </Button>
      )}
      {!goalAction && automatic && (
        <Button
          size="sm"
          className="team-auto-send"
          aria-label={(automatic.queued ? 'Queue for ' : 'Send to ') + automatic.name}
          title={
            (automatic.queued ? 'Queue for ' : 'Send to ') +
            automatic.name +
            ' for a read-only reply (Enter)'
          }
          disabled={locked || blocked || orphan}
          onClick={automatic.send}
        >
          <Send />
          <span className="max-w-32 truncate">
            {automatic.queued ? 'Queue for ' : 'Send to '}
            {automatic.name}
          </span>
        </Button>
      )}
    </div>
  )
}
