import { WorkPicker, WorkMessage } from './WorkCards'
import { resolveLinks, type WorkIndex } from './workLinks'
import { EmojiPicker } from './EmojiPicker'
import { RecipientPicker } from './RecipientPicker'
import type { RecordItem } from '../../shared/contracts'
import type { Selection } from './formatDraft'
import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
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
  SendHorizontal,
  MessagesSquare,
  Eye,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Toolbar, ToolbarButton } from '@/components/ui/toolbar'
import { Kbd } from '@/components/ui/kbd'
import './messageBar.css'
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
  goalAction?: {
    kind: 'resume' | 'pause' | 'continue' | 'stop' | 'proposal' | 'steer' | 'staff'
    send: () => void
  }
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
  const formatsId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const firstTool = useRef<HTMLButtonElement>(null)
  const [strip, setStrip] = useState<'collapsed' | 'pointer' | 'keyboard'>('collapsed')
  const formatting = strip !== 'collapsed'
  const mac = navigator.platform.includes('Mac')
  // A pointer gesture must preserve Slate’s selection. Keyboard activation
  // instead moves directly to the first command in the roving toolbar.
  useLayoutEffect(() => {
    if (strip === 'keyboard') firstTool.current?.focus()
  }, [strip])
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
    <div className="team-write" data-compose={draft.trim() ? 'draft' : 'empty'}>
      {formatting && (
        <Toolbar
          id={formatsId}
          aria-label="Text formatting"
          className="team-format"
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            event.preventDefault()
            event.stopPropagation()
            setStrip('collapsed')
            trigger.current?.focus()
          }}
        >
          {options.map(([kind, label, Icon, key], i) => (
            <ToolbarButton
              key={kind}
              ref={i === 0 ? firstTool : undefined}
              label={label}
              shortcut={key && (mac ? '⌘' : 'Ctrl+') + key}
              aria-keyshortcuts={key ? (mac ? 'Meta+' : 'Control+') + key : undefined}
              disabled={locked}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => format(kind)}
            >
              <Icon />
            </ToolbarButton>
          ))}
        </Toolbar>
      )}
      {input}
      <div className="compose-tools" role="group" aria-label="Message actions">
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
                  <Kbd className="ml-auto">
                    {mac ? '⌘' : 'Ctrl+'}
                    {shortcut}
                  </Kbd>
                )}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <p className="px-2 py-1 text-xs text-muted-foreground">
              {goalAction
                ? {
                    pause: 'Enter pauses work',
                    continue: 'Enter resumes work',
                    stop: 'Enter stops work',
                    resume: 'Enter replies and resumes',
                    staff: 'Enter updates the team',
                    steer: 'Enter updates the brief',
                    proposal: 'Enter replies to the proposal',
                  }[goalAction.kind]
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
        <Button
          variant="ghost"
          size="icon-sm"
          ref={trigger}
          title="Formatting"
          aria-expanded={formatting}
          aria-controls={formatting ? formatsId : undefined}
          aria-label="Formatting"
          aria-pressed={formatting}
          disabled={locked}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) =>
            setStrip(formatting ? 'collapsed' : e.detail === 0 ? 'keyboard' : 'pointer')
          }
        >
          <CaseSensitive />
        </Button>
        {recipients && !locked && (
          <RecipientPicker
            {...recipients}
            draft={draft}
            apply={(body) => replace({ body, start: body.length, end: body.length })}
          />
        )}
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
      </div>
      <div className="compose-send">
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
        <span role="status" className="sr-only start-0">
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
                  : postOnly
                    ? 'Save a local note outside automatic agent context'
                    : automatic || ask || holdSend
                      ? 'Post to the channel without asking for a reply'
                      : direct
                        ? direct === 'queue'
                          ? 'Queue for agent (Enter)'
                          : 'Send to agent (Enter)'
                        : 'Post without asking for a reply (Enter)'
            }
            disabled={!draft.trim() || orphan || locked || blocked}
            onClick={send}
          >
            {saving ? (
              <Spinner aria-hidden className="motion-reduce:animate-none" />
            ) : saved ? (
              <Check />
            ) : !automatic && !postOnly ? (
              <SendHorizontal />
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
            <SendHorizontal />
            <span className="min-w-0 max-w-32 truncate">
              {automatic.queued ? 'Queue for ' : 'Send to '}
              {automatic.name}
            </span>
          </Button>
        )}
      </div>
    </div>
  )
}
