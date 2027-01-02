import { ChatConnection, FirstChat, type ChatSetup } from './FirstChat'
import { CatchUp, SaveMessage, useLocalList } from './CatchUp'
import { profileInfo, workingOn } from '../../shared/profileInfo'
import { RoomTools, roomNames, useFavorites } from './RoomTools'
import { ProfileRuntime, Profile, ProfileDirectory } from './Profile'
import { usePersonnel } from './Personnel'
import { WorkCards, WorkMessage } from './WorkCards'
import { workIndex, resolveLinks } from './workLinks'
import { useBoard } from '../board/useBoard'
import { boardIntent } from '../../shared/boardIntent'
import { direction, steeringTarget, sessionIntent } from './steering'
import { staffProject, teamMembers } from '../../shared/production/staffing'
import { AgentQuestion } from './AgentQuestion'
import { parseQuestion } from '../../shared/production/questions'
import { starterOverview } from '../workspace/storage'
import { projectBrief, resolveTeamBrief, teamBrief, usesProjectBrief } from './teamBrief'
import { ProjectPeople } from './ProjectPeople'
import { leadQuestion } from '../../shared/production/contracts'
import { useLeadReply } from '../production/Clarifications'
import { confirmedMemory } from './memoryReceipt'
import { MemoryNotice, SkillNotice } from './MemoryNotice'
import { useMemoryConversation } from './MemoryConversation'
import { ProjectError, useProjectWork } from '../production/ProjectWork'
import { ChatGoal, useChatGoal } from './ChatGoal'
import {
  confirmation,
  stopRequest,
  requestsSpecialists,
} from '../../shared/production/confirmation'
import { flushWrites } from '../workspace/storage'
import { channelAssignment, specialistTeam, staffingContext } from './specialistTeam'
import { declinedOffer, reversesDecline, confirmedGoal, goalOffer, retryOffer } from './goalRequest'
import { Reactions } from './Reactions'
import { ActivityControls, WorkMessageRow } from './WorkMessageRow'
import {
  workLabel,
  channelTimeline,
  type ActivityFilter,
  type WorkMessage as ActivityMessage,
  workMessageId,
} from './workMessages'
import { BrowserPreviews, ComparisonLinks } from './ComparisonLinks'
import { VirtualMessages } from './VirtualMessages'
import { FollowReplies } from './FollowReplies'
import { channelReplies, goalMessages } from './goalMessages'
import { threadProgress } from './threadProgress'
import { ThreadProgress } from './ThreadProgressPanel'
import { RevisionRequest } from '../goals/RevisionRequest'
import { threadReviewer, type ThreadReview } from './threadRevision'
import { ThreadRecheck } from './ThreadRecheck'
import { TurnControl } from '../goals/TurnControl'
import { ArtifactFile } from '../transcript/ArtifactFile'
import { ArtifactList } from '../transcript/ArtifactList'
import { CycleArtifacts, type DemoActions } from '../transcript/CycleArtifacts'
import { turnArtifacts } from '../transcript/artifactSources'
import { arrival, type Tail } from './arrival'
import { ChannelOverview } from './ChannelOverview'
import { ChangingText } from '@/components/ui/changing-text'
import { pendingFollowUp } from './pendingFollowUp'
import { captureContinuation, restoreContinuation } from './continuation'
import { RecentAnswers } from './RecentAnswers'
import { recentAnswers } from './answerPicker'
import { PendingReplies } from './PendingReplies'
import { pendingReplies } from './replyStatus'
import { channelReply, goalReply } from './channelReply'
import { ComposerPresence, ReplyActivity, TypingIndicator } from './TypingIndicator'
import { waitingQuestion } from '../../shared/loops'
import { PromoteGuide } from './PromoteGuide'
import { MessageTime } from './MessageTime'
import { ExchangePreview } from './ExchangePreview'
import { waitingRequests } from './waiting'
import { WaitingForYou } from './WaitingForYou'
import { DecisionHistory } from '../goals/DecisionHistory'
import { CheckHistory } from './CheckHistory'
import { AskBar } from './AskBar'
import { ReplyTarget } from './ReplyTarget'
import { roomIntent, groupPlan, isGroup, roomMention } from './groupChat'
import { channelHistory } from './channelHistory'
import { matchesQuote, quoteReply, threadContext, type ThreadContext } from './threadAsk'
import { builtins } from '../../shared/pipelines'
import { channelAsk } from './channelAsk'
import { directChat, directChannel } from './directChat'
import { projectChat, shiftMessages } from './projectChat'
import { OnShift, QuotedNote, NoteReplies } from './LiveCrew'
import { MessageActions, useCompactActions } from './MessageActions'
import type { StickToBottomContext } from 'use-stick-to-bottom'
import { useReducedMotion } from 'motion/react'
import { replyNavigation, type ReplyNavigation } from './replyNavigation'
import { delegate } from './delegate'
import { toast } from 'sonner'
import { CiSource } from './CiSource'
import { GitHubSource } from './GitHubSource'
import { BranchSource } from './BranchSource'
import { UnreadMenu } from './UnreadMenu'
import { ChannelReadMarker } from './ChannelReadMarker'
import { ChannelHistoryRows } from './ChannelHistoryRows'
import { ThreadReadMarker } from './ThreadReadMarker'
import { PaneBoundary } from '../workspace/PaneBoundary'
import { currentSource, threadSelection, type ThreadSelection } from '../goals/teamBrief'
import { ReviewTrail } from './ReviewTrail'
import { DeliveryReply } from './DeliveryReply'
import { sessionCode } from '../../shared/sessionCode.ts'
import { Following } from './FollowedThreads'
import { threadKey } from './following'
import { Drafts } from './DraftList'
import { draftId, possiblePost } from './drafts'
import { linkedTask } from '../workspace/frictionState'
import { TeamSteer, useThreadSteering } from './TeamSteer'
import { steerTargets } from './sessionReplies'
import { DeliveryDirection, GoalDirection } from './GoalDirection'
import { activeReview, goalThread } from './builderMessages'
import type { Inbox } from './Inbox'
import type { Update } from './feed'
import type { useGoals } from '../goals/useGoals'
import { agentRole, belongsTo, taskRole } from '../tasks/identity'
import { EditorSplit } from '../workspace/EditorSplit'
import type { Draft } from '../workspace/library'
import { TeamKnowledge } from './TeamKnowledge'
import { canReference, referenceDraft, type ReferenceDraft } from './knowledgeDraft'
import { Decision } from './Decision'
import { Portrait } from '../workspace/Crew'
import { lazy, Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  BookPlus,
  ChevronDown,
  Brain,
  GitBranch,
  Target,
  Bell,
  BellRing,
  Hash,
  FileCode2,
  UserRound,
  ClipboardCheck,
  Route,
  ArrowUpRight,
  MessageCircle,
  Pin,
  Plus,
  Square,
  Search,
  X,
  CornerDownRight,
  MessagesSquare,
  ArrowLeft,
  ThumbsUp,
} from 'lucide-react'
import { Button, Pressable } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { MessageBar } from './MessageBar'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from '@/components/ai-elements/conversation'
import { SessionResult } from './SessionResult'
import { Dialog } from '../ui'
import { DiscussionDirection } from './DiscussionDirection'
import { DiscussionSetup } from './DiscussionSetup'
import { previousAssignment, existingThread, speaker, type Plan } from './discussion'
import type { TeamPost, Connection } from '../../shared/contracts'
import type { Task } from '../tasks/types'
import type { TeamState } from './useTeam'
import type { Library } from '../workspace/library'
import { WorkActivity } from './TypingIndicator'
import './team.css'
import './messageGrid.css'
import './builderMessages.css'

const GoalComposer = lazy(() =>
  import('../goals/GoalComposer').then((m) => ({ default: m.GoalComposer })),
)
const BuilderReview = lazy(() =>
  import('../goals/BuilderReview').then((m) => ({ default: m.BuilderReview })),
)
type Props = {
  motion?: boolean
  setup?: ChatSetup
  openBoard?: () => void
  openTicket: (id: string) => void
  sendReviewNote?: ThreadReview['send']
  demoActions?: DemoActions
  viewFixes?: () => void
  openGoal: (id: string) => void
  start: (d: Draft) => void
  update: (id: number, patch: Partial<Task>) => void
  triage: (id: string) => void
  inspectGitHub: (topic: NonNullable<TeamPost['github'] | TeamPost['ci']>) => void
  inspectBranch?: (topic: NonNullable<TeamPost['branch']>) => void
  openSource?: (ref: string) => void
  inbox: Inbox
  control: ReturnType<typeof useGoals>
  team: TeamState
  library: Library
  repo: string
  tasks: Task[]
  show: (t: Task, tab?: string, post?: Update) => void
  connection?: Connection
}
export function Team({
  openBoard,
  openTicket,
  sendReviewNote,
  demoActions,
  viewFixes,
  inspectGitHub,
  inspectBranch,
  openSource,
  openGoal,
  triage,
  inbox,
  control,
  start,
  update,
  team,
  library,
  repo,
  tasks,
  show,
  connection,
  motion = true,
  setup: chatSetup,
}: Props) {
  const workbench = useProjectWork()
  const board = useBoard()
  const live = team.live?.root.repo === repo ? team.live : undefined
  const current = live ? team.current : undefined
  const checkout = connection?.project === repo ? connection.cwd : undefined
  const unavailable =
    team.live && !live
      ? 'A discussion is running in another project.'
      : connection && !checkout
        ? 'Select the connected project to run a discussion.'
        : undefined
  const posts = inbox.rows
  const waiting = waitingRequests(repo, posts, inbox.actions, control.goals)
  const requests = new Map(waiting.map((item) => [item.post, item.kind]))
  const pendingItems = useMemo(
    () => pendingReplies(repo, posts, team.queued),
    [repo, posts, team.queued],
  )
  const pendingRequest = inbox.comparisons.requests[0]
  const channel = inbox.location?.channel ?? live?.root.channel ?? 'general'
  const parent = inbox.location?.parent
  const currentRoom = inbox.comparisons.rooms.get(channel)
  const issueRoom = currentRoom?.anchor.repo === repo ? currentRoom : undefined
  const [reference, curate] = useState<ReferenceDraft>()
  const [delivery, propose] = useState<ThreadSelection>()
  const [confirmed, configure] = useState<ReturnType<typeof confirmedGoal>>()
  const [decision, review] = useState<TeamPost>()
  const eligible = tasks.filter(
    (t) =>
      t.repo === repo && t.stage !== 'Done' && t.stage !== 'Queued' && t.source !== 'Transcript',
  )
  const { pane, compact, menu } = useCompactActions()
  const conversation = useRef<StickToBottomContext>(null)
  const reducedMotion = useReducedMotion() || !motion
  const composer = useRef<HTMLDivElement>(null)
  const destination = { repo, channel, parent }
  const key = draftId(destination)
  const rowDraft = team.drafts.find((d) => d.id === key)
  const [selectedReply, selectReply] = useState<{
    location: typeof inbox.location
    quote: ReturnType<typeof quoteReply>
  }>()
  if (selectedReply && selectedReply.location !== inbox.location) selectReply(undefined)
  const replyingTo = rowDraft
    ? rowDraft.quoted
    : selectedReply?.location === inbox.location
      ? selectedReply?.quote
      : undefined
  const pending = team.pending.get(key)
  const savedHere = !rowDraft && team.receipt?.id === key
  const possibleDuplicate = rowDraft && !pending && possiblePost(rowDraft, posts)
  const draft = rowDraft?.body ?? ''
  function clearContinuation() {
    if (team.editDraft(destination, draft, undefined, undefined, null)) composer.current?.focus()
  }
  const askButton = useRef<HTMLButtonElement>(null)
  // Freeze the conversation target on the first keystroke. A question that
  // arrives while a draft is being written must never consume that draft.
  function set(message: string) {
    const link =
      !parent && !privateChat && !draft.trim() && message.trim()
        ? captureContinuation({
            type: 'begin',
            key,
            latest,
            now: Date.now(),
            live:
              !parent &&
              !search &&
              !pinned &&
              canQueue &&
              live?.root.channel === channel &&
              (scope.at(-1)?.id === live.root.id ||
                (live.after &&
                  scope.some(
                    (row) => row.id === live.root.id && row.quoted?.id === scope.at(-1)?.id,
                  )))
                ? live
                : undefined,
          })
        : undefined
    return team.editDraft(
      destination,
      message,
      steering.pending
        ? null
        : steering.mode.phase === 'answering' && !steering.held
          ? steering.question
          : undefined,
      replyingTo,
      link,
      proposal?.answer.id ?? declined?.answer.id,
      requestsSpecialists(message) && hiringTarget ? steeringTarget(hiringTarget) : scopedTarget,
    )
  }
  const later = useLocalList(repo, 'later')
  const { favorites, toggle: star } = useFavorites(repo)
  const channelsRef = useRef<HTMLElement>(null)
  const [teamRequest, requestTeam] = useState<{
    repo: string
    id: string
    brief: string
    detected: boolean
  }>()
  const [channelsOpen, showChannels] = useState(false)
  const channelButton = useRef<HTMLButtonElement>(null)
  // Keep the current channel visible when opening the narrow list.
  useLayoutEffect(() => {
    const channels = channelsRef.current
    if (!channels) return
    const reveal = () => {
      channels.querySelector('[aria-current="page"]')?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
      })
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(channels)
    return () => observer.disconnect()
  }, [channel, channelsOpen, favorites])
  const [search, find] = useState('')
  const [headerJump, setHeaderJump] = useState<HTMLSpanElement | null>(null)
  const [pinned, toggle] = useState(false)
  const target = useRef<HTMLElement>(null)
  const navigation = useRef<ReplyNavigation>({ phase: 'idle' })
  const recentTrigger = useRef<HTMLButtonElement>(null)
  function replyTo(message: Update, button?: HTMLElement) {
    const location = {
      channel,
      parent: message.parent || message.id,
      ...(message.parent ? { focus: message.id } : {}),
    }
    if (message.parent && message.body.trim()) {
      const existing = team.drafts.find((d) => d.id === draftId({ repo, ...location }))
      if (existing) toast.info('Kept your existing thread draft and its recipient.')
      else selectReply({ location, quote: quoteReply(message) })
    }
    navigation.current = replyNavigation(navigation.current, {
      type: 'open',
      repo,
      location,
      source: message.id,
      top: button?.closest('.channel-overview')
        ? button.getBoundingClientRect().top
        : button?.closest('article')?.getBoundingClientRect().top,
      overview: !!button?.closest('.channel-overview'),
    })
    inbox.visit(location)
  }
  function backToChannel() {
    const state = navigation.current
    const focus =
      state.phase === 'reading' && scope.some((p) => p.id === state.source) ? state.source : parent
    const location = { channel, focus }
    navigation.current = replyNavigation(state, { type: 'back', repo, location })
    inbox.visit(location)
  }
  useLayoutEffect(() => {
    find('')
    toggle(false)
    showChannels(false)
    const request = navigation.current
    const location = inbox.location
    const next = replyNavigation(request, { type: 'arrive', repo, location })
    navigation.current = next
    if (request.phase === 'opening' && next.phase === 'reading') {
      composer.current?.focus({ preventScroll: true })
    }
    if (!location?.focus) return
    const restore = () => {
      const row = target.current
      if (!row) return
      const view = conversation.current?.scrollRef.current
      if (
        view &&
        request.phase === 'returning' &&
        request.repo === repo &&
        location === request.location
      ) {
        if (request.top === undefined) {
          recentTrigger.current?.focus({ preventScroll: true })
          return
        }
        conversation.current?.stopScroll()
        view.scrollTop += row.getBoundingClientRect().top - request.top
        row.querySelector<HTMLButtonElement>('[data-reply]')?.focus({ preventScroll: true })
      } else {
        row.scrollIntoView({ block: 'center' })
        if (request.phase !== 'opening' && row.hasAttribute('tabindex'))
          row.focus({ preventScroll: true })
      }
    }
    // The channel can change height as the thread closes and the message
    // actions switch layouts. Keep the anchor until the reader moves away.
    const frame = requestAnimationFrame(restore)
    const view = conversation.current?.scrollRef.current
    const content = view?.firstElementChild
    if (!view || !content || request.phase !== 'returning' || request.top === undefined)
      return () => cancelAnimationFrame(frame)
    const top = request.top
    const observer = new ResizeObserver(() => {
      const row = target.current
      if (row && view.contains(row)) view.scrollTop += row.getBoundingClientRect().top - top
    })
    observer.observe(content)
    const release = () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
    const events = ['wheel', 'pointerdown', 'keydown', 'touchstart']
    for (const event of events) document.addEventListener(event, release, true)
    return () => {
      release()
      for (const event of events) document.removeEventListener(event, release, true)
    }
  }, [repo, inbox.location])
  const [adding, add] = useState(false)
  const [setup, plan] = useState<
    | { phase: 'closed' }
    | { phase: 'compose'; key: string; context?: ThreadContext }
    | NonNullable<ReturnType<typeof existingThread>>
  >({ phase: 'closed' })
  const pool = library.list('Agents').filter((a) => !a.repo || a.repo === repo)
  // Staffing controls assignment and channel invitations. A direct message
  // is an explicit choice and its history stays accessible off project.
  const excluded = new Set(workbench.desk.data?.staffing?.excluded)
  const workLinks = workIndex({
    repo,
    scope: workbench.linkScope(repo),
    board: checkout ? board.board : undefined,
    owners: new Map(pool.map((a) => [a.id, a.name])),
    tasks,
    goals: control.goals,
    tickets: checkout ? workbench.desk.data?.tickets : undefined,
    openBoard: board.open,
    openSession: workbench.openSession,
    openGoal,
    show,
  })
  const agents = pool.filter((a) => !excluded.has(a.id))
  const canQueue = !!live && team.canGuide && !live.canceled
  const dm = directChat(channel, repo, pool, !!checkout, !!team.live && (!canQueue || !!parent))
  const privateChat = dm.phase !== 'channel'
  const person = 'agent' in dm ? dm.agent : undefined
  const [lead, assign] = useState<string>()
  const scope = useMemo(() => posts.filter((p) => p.channel === channel), [posts, channel])
  const handoffs = goalMessages(repo, channel === 'goals' ? posts : [])
  const repliesByParent = channelReplies(scope, handoffs.receipts, inbox.relays.echoes)
  for (const [id, replies] of repliesByParent)
    if (replies.every((row) => inbox.relays.inline.has(row))) repliesByParent.delete(id)
  const interrupted =
    privateChat &&
    scope.some(
      (p) => p.discussion && p.id !== live?.root.id && pendingItems.get(p)?.phase !== 'queued',
    )
  const savedRoots = new Set(
    team.posts
      .filter((p) => p.repo === repo && p.channel === channel && !p.parent && !p.assignment)
      .map((p) => p.id),
  )
  const channels = roomNames(posts)
  function resolveQuote(quote: ReturnType<typeof quoteReply>, root?: string) {
    const matches = scope.filter((row) => row.parent === root && matchesQuote(row, quote))
    return matches.length === 1 ? () => jump(matches[0]) : undefined
  }
  const open = scope.find((p) => p.id === parent)
  const threadGoal = control.goals.find(
    (g) => g.repo === repo && g.id === (open?.work?.goal ?? open?.builder?.goal),
  )
  const progress =
    threadGoal && open && channel === 'goals' && !open.parent
      ? threadProgress(control.goals, repo, open.id, tasks)
      : undefined
  const origin = threadGoal && currentSource(threadGoal, team.posts)
  const orphan = !!parent && !open
  const relays = inbox.relays
  const recent =
    !parent && !privateChat ? recentAnswers(repo, channel, relays.parents, relays.recipients) : []
  const context =
    parent && (draft.trim() || setup.phase === 'compose')
      ? threadContext(repo, channel, parent, posts, replyingTo, relays.parents)
      : undefined
  const direct = checkout ? steerTargets(open, scope) : []
  const steering = useThreadSteering(key, open, direct, scope, rowDraft, team.addressDraft)
  const chat = useMemo(() => projectChat(repo, posts, open), [repo, posts, open])
  const waitingForAnswer =
    open &&
    !privateChat &&
    !direct.length &&
    !rowDraft?.answerTo &&
    (threadGoal
      ? !!waitingQuestion(threadGoal)
      : control.goals.some(
          (g) =>
            g.repo === repo && chat.deliveries.some((d) => d.goal === g.id) && waitingQuestion(g),
        ))
  const personnel = usePersonnel(
    checkout &&
      !orphan &&
      !pending &&
      !threadGoal &&
      !replyingTo &&
      !rowDraft?.answerTo &&
      !rowDraft?.quoted &&
      !rowDraft?.locations?.length &&
      !possibleDuplicate &&
      !waitingForAnswer
      ? rowDraft
      : undefined,
    library,
    pool,
    person,
    () => composer.current?.focus(),
  )
  const ask =
    !personnel && !orphan && !privateChat && !pending
      ? channelAsk(repo, channel, draft, agents, !!checkout, !!team.live && (!canQueue || !!parent))
      : undefined
  const latest =
    !search && !pinned && !live && recent[0] && recent[0].answer === scope.at(-1)
      ? recent[0]
      : undefined
  const link = restoreContinuation(rowDraft, live, tasks, relays.parents, relays.recipients)
  const waitingTarget = link.phase === 'waiting' ? link.target : undefined
  const suggested = link.phase === 'linked' ? quoteReply(link.answer) : undefined
  const followContext: ThreadContext | undefined =
    link.phase === 'unavailable'
      ? {
          phase: 'unavailable',
          reason:
            'The original reply could not be verified. Clear the reply target to start a new topic.',
        }
      : link.phase === 'linked' && link.answer.parent
        ? threadContext(repo, channel, link.answer.parent, posts, suggested, relays.parents)
        : undefined
  const publicChannel = channel !== 'goals' && !privateChat && !parent && ask?.phase === 'local'
  const room = publicChannel ? roomIntent(draft) : 'single'
  const broadcast = publicChannel && roomMention.test(draft.trimStart())
  const conversational =
    ask?.phase === 'local' &&
    draft.trim() &&
    room !== 'quiet' &&
    (broadcast || !draft.trimStart().startsWith('@')) &&
    !rowDraft?.answerTo &&
    !waitingForAnswer &&
    !possibleDuplicate
  const quotedGoal =
    channel === 'goals' &&
    parent &&
    replyingTo &&
    context &&
    (threadGoal || open?.work?.goal || open?.builder?.goal) &&
    conversational &&
    !steering.pending &&
    !steering.held &&
    steering.mode.phase !== 'answering' &&
    !scope.some(
      (p) =>
        p.id === replyingTo.id && p.reply?.type === 'note' && p.reply.update.kind === 'blocker',
    )
      ? goalReply(
          repo,
          parent,
          replyingTo.id,
          agents,
          context,
          relays.recipients,
          !progress || progress.goal !== threadGoal
            ? 'missing'
            : !checkout
              ? 'offline'
              : team.live
                ? 'busy'
                : 'ready',
        )
      : undefined
  const latestMessage = scope.findLast((p) => !parent || p.parent === parent || p.id === parent)
  const conversationRoot =
    open ??
    (latestMessage?.parent ? scope.find((p) => p.id === latestMessage.parent) : latestMessage)
  const available =
    checkout &&
    !pending &&
    !interrupted &&
    !orphan &&
    !search &&
    !pinned &&
    !threadGoal &&
    !direct.length &&
    !chat.deliveries.length &&
    !rowDraft?.answerTo &&
    !possibleDuplicate &&
    !draft.trimStart().startsWith('@') &&
    !waitingForAnswer &&
    !team.live
  const workRoot = !parent && issueRoom ? issueRoom.anchor : conversationRoot
  const links = workRoot && inbox.comparisons.byRoot.get(workRoot)
  const questions = links?.filter(
    ({ ticket }) =>
      leadQuestion(ticket) ||
      (ticket.conversational &&
        (ticket.phase === 'building' ||
          ticket.phase === 'researching' ||
          ticket.phase === 'paused' ||
          ticket.approval)),
  )
  // A status reply can be the latest message without changing the assignment.
  // Never substitute another thread or DM for an explicitly scoped request.
  const hiringTarget = useMemo(
    () =>
      !replyingTo && !orphan && (!privateChat || open)
        ? channelAssignment(inbox.comparisons.byRoot, channel, open ?? issueRoom?.anchor)
        : undefined,
    [open, issueRoom, replyingTo, orphan, privateChat, channel, inbox.comparisons.byRoot],
  )
  const hiringRequest = requestsSpecialists(draft)
  const leadTicket =
    hiringRequest && hiringTarget
      ? hiringTarget
      : questions?.length === 1
        ? questions[0].ticket
        : undefined
  const leadReply = useLeadReply(leadTicket)
  const intent =
    personnel ||
    boardIntent(
      draft,
      agents.map((a) => a.name),
    )
      ? undefined
      : direction(draft, leadTicket)
  const recruit = !personnel && !leadReply && hiringRequest && !!hiringTarget
  const redirection = recruit ? 'steer' : intent === 'ask' ? undefined : intent
  const leadTarget = leadTicket && steeringTarget(leadTicket)
  const respondingToGoal =
    latestMessage?.author === 'You' &&
    leadTicket?.origins?.some(
      (origin) => origin.kind === 'team' && origin.thread.messages.at(-1)?.id === latestMessage.id,
    )
  const scopedTarget =
    (open || issueRoom || respondingToGoal || recruit) && !replyingTo ? leadTarget : undefined
  const staleTarget = !!rowDraft?.goalTarget && rowDraft.goalTarget !== scopedTarget
  const heldTarget =
    staleTarget || (!!rowDraft?.goalTarget && !available && !!(redirection || leadReply))
  function targetDraft(target?: string) {
    if (rowDraft && team.targetDraft(rowDraft, target)) composer.current?.focus()
  }
  const replying =
    available &&
    !replyingTo &&
    (leadReply || redirection) &&
    (open || issueRoom || respondingToGoal || recruit) &&
    (!draft.trim() || rowDraft?.goalTarget === leadTarget)
  const suggestEdit =
    available &&
    intent === 'ask' &&
    !replyingTo &&
    (open || issueRoom || respondingToGoal) &&
    rowDraft?.goalTarget === leadTarget
  const manager = redirection ? leadTicket?.crew?.delivery : leadTicket?.crew?.lead
  const leadName = manager?.name.split(/\s+/)[0]
  const pauseAction = redirection === 'pause' || redirection === 'resume' ? redirection : undefined
  const pauseChoice =
    pauseAction &&
    (pauseAction === 'pause'
      ? { label: 'Pause work', hint: 'Keep this goal paused until you resume it.' }
      : { label: 'Resume work', hint: 'Continue this goal with Codex.' })
  const waitingCommand = leadReply && sessionIntent(draft)
  const stopping =
    replying && !waitingCommand && (redirection === 'stop' || (!!leadReply && stopRequest(draft)))
  const tooLong = draft.trim().length > 2000
  const canAnswer =
    replying &&
    !waitingCommand &&
    draft.trim() &&
    !tooLong &&
    (stopping || redirection ? workbench.desk.phase !== 'writing' : !leadReply?.disabled)
  async function sendSuggestion() {
    if (!suggestEdit || !leadTicket || tooLong) return
    const saved = await workbench.run({
      type: 'steer',
      id: leadTicket.id,
      changes: draft.trim(),
      commit: leadTicket.approval?.commit,
    })
    if (saved) recordGuidance(draft)
  }
  const staffingBrief = leadTicket ? staffingContext(leadTicket, draft) : ''
  const linkedIssue = leadTicket?.boardIssue
    ? board.board?.issues.find((issue) => issue.id === leadTicket.boardIssue)
    : undefined
  const staffingOwner = linkedIssue ? linkedIssue.assignee : leadTicket?.boardSnapshot?.assignee
  const recruiting = useRef(false)
  const [hiring, setHiring] = useState(false)
  const activeTarget = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    activeTarget.current = replying && recruit ? scopedTarget : undefined
    return () => {
      activeTarget.current = undefined
    }
  }, [replying, recruit, scopedTarget])
  const specialists = useMemo(
    () =>
      recruit && replying && leadTicket
        ? specialistTeam(
            library.assigned ?? library.data,
            repo,
            staffingBrief,
            workbench.desk.data?.experience?.stack ?? [],
            workbench.desk.data?.staffing,
            workbench.desk.data?.experience?.skills,
            staffingOwner,
            leadTicket,
            library.policy?.assign,
          )
        : undefined,
    [
      recruit,
      replying,
      leadTicket,
      library.assigned,
      library.policy,
      library.data,
      repo,
      workbench.desk.data,
      staffingBrief,
      staffingOwner,
    ],
  )
  const proposedTeam = teamMembers(specialists?.crew)
  const assignedTeam = teamMembers(leadTicket?.crew)
  const sameTeam =
    specialists &&
    proposedTeam.length === assignedTeam.length &&
    proposedTeam.every((a) => assignedTeam.some((b) => a.id === b.id)) &&
    (!staffingOwner ||
      specialists.crew.builders[0]?.id !== staffingOwner ||
      leadTicket?.crew?.builders[0]?.id === staffingOwner)
  async function answerLead() {
    if (!canAnswer || !leadTicket) return
    if (leadReply) {
      if (await leadReply.send(draft)) recordGuidance(draft)
      return
    }
    if (!redirection || recruiting.current) return
    if (pauseAction) {
      const saved = await workbench.run({ type: pauseAction, id: leadTicket.id })
      if (saved) recordGuidance(draft.trim())
      return
    }
    if (specialists) {
      if (sameTeam) {
        toast.info('Already assigned: ' + proposedTeam.map((a) => a.name).join(', '))
        recordGuidance(draft)
        return
      }
      recruiting.current = true
      setHiring(true)
      try {
        if (specialists.hires.length && !library.hireTeam(specialists.hires)) return
        await flushWrites()
        const notice = specialists.hires.length
          ? 'The new specialists are on the project roster. '
          : ''
        if (!scopedTarget || activeTarget.current !== scopedTarget) {
          toast.info(notice + 'The session changed before reassignment. Check the current team.')
          return
        }
        const saved = await workbench.run({
          type: 'staffGoal',
          id: leadTicket.id,
          crew: specialists.crew,
          request: draft.trim(),
        })
        if (saved) {
          recordGuidance(draft)
          toast.success('Updated the team for ' + leadTicket.title)
        } else toast.error(notice + 'The new assignment wasn’t confirmed.')
      } catch {
        toast.error('Couldn’t confirm the roster change. Your request is still here.')
      } finally {
        recruiting.current = false
        setHiring(false)
      }
      return
    }
    const { desk, run } = workbench
    const crew = staffProject(
      agents.filter((a) => !a.repo || a.repo === repo),
      staffingBrief,
      desk.data?.experience?.stack ?? [],
      desk.data?.staffing,
      desk.data?.experience?.skills,
      staffingOwner,
    )
    const result = await run(
      stopping
        ? { type: 'cancel', id: leadTicket.id }
        : {
            type: 'steer',
            changes: draft.trim(),
            id: leadTicket.id,
            commit: leadTicket.approval?.commit,
            crew,
          },
    )
    if (result) recordGuidance(draft)
  }
  const freshOffer =
    available && !leadTicket
      ? goalOffer(scope, relays.finalReplies, parent, board.board)
      : undefined
  const previous =
    available && !leadTicket && !freshOffer
      ? retryOffer(scope, relays.finalReplies, parent, board.board)
      : undefined
  const retry =
    previous &&
    !workbench.desk.data?.tickets.some((ticket) =>
      ticket.origins?.some((o) => o.kind === 'team' && o.thread.selected === previous.yes.id),
    )
      ? previous
      : undefined
  const declined =
    available && !leadTicket && !freshOffer && !retry && !replyingTo
      ? declinedOffer(scope, relays.finalReplies, parent)
      : undefined
  const offer = freshOffer ?? retry?.offer ?? (reversesDecline(draft) ? declined : undefined)
  const proposal =
    offer &&
    (!replyingTo || matchesQuote(offer.answer, replyingTo)) &&
    (!rowDraft ||
      (rowDraft.proposalId === offer.answer.id && rowDraft.updated >= offer.answer.created)) &&
    !links?.some((link) => link.post.id === offer.answer.id)
      ? offer
      : undefined
  const chatGoal = useChatGoal(repo, agents, proposal, library.policy?.usage)
  const typed = chatGoal && confirmation(draft)
  const showOffer = !staleTarget && chatGoal && (!draft.trim() || typed)
  const adHocQuestion =
    available &&
    !draft.trim() &&
    !replyingTo &&
    !leadTicket &&
    latestMessage &&
    relays.finalReplies.has(latestMessage) &&
    parseQuestion(latestMessage.body)
  function pickAnswer(value: string) {
    set(value)
    requestAnimationFrame(() => composer.current?.focus())
  }
  const localMemory = useMemoryConversation(
    key,
    rowDraft,
    !!checkout &&
      !personnel &&
      !replying &&
      !pending &&
      !replyingTo &&
      !rowDraft?.answerTo &&
      !rowDraft?.quoted &&
      !rowDraft?.locations?.length &&
      !possibleDuplicate &&
      !orphan &&
      !waitingForAnswer,
    privateChat,
    () => composer.current?.focus(),
  )
  const memory = localMemory.intent
  const memoryOnly = localMemory.only || !!personnel
  const group =
    room === 'group' &&
    conversational &&
    !memory &&
    !personnel &&
    !waitingTarget &&
    !suggested &&
    !replyingTo
      ? groupPlan(repo, channel, draft, agents, recent.map((r) => r.profile).reverse())
      : undefined
  const audience =
    group && new Intl.ListFormat('en').format(group.speakers.map((s) => s.agent.name))
  const brief =
    checkout &&
    workbench.desk.data &&
    workbench.desk.project === repo &&
    !orphan &&
    !pending &&
    !replying &&
    !replyingTo &&
    !personnel &&
    !memory &&
    !typed &&
    !rowDraft?.answerTo &&
    !rowDraft?.quoted &&
    !rowDraft?.locations?.length &&
    !waitingForAnswer &&
    !possibleDuplicate &&
    !heldTarget &&
    !threadGoal
      ? teamBrief(draft)
      : undefined
  const automatic =
    replying || typed || memoryOnly || brief !== undefined
      ? undefined
      : (quotedGoal ??
        (checkout &&
        (!team.live || (canQueue && (!parent || savedRoots.has(parent)))) &&
        !orphan &&
        conversational &&
        !direct.length &&
        !threadGoal &&
        !open?.work &&
        !scope.some((p) => p.id === replyingTo?.id && p.reply?.type === 'steering') &&
        !(open && chat.deliveries.length)
          ? group
            ? { phase: 'ready' as const, plan: group, name: 'team' }
            : waitingTarget
              ? pendingFollowUp(waitingTarget, repo, channel, agents, posts, relays.parents)
              : channelReply(repo, channel, agents, context ?? followContext, relays.recipients)
          : undefined))
  const shift = shiftMessages(chat.live, posts, inbox.actions)
  const baseTimeline =
    channel === 'general' && !parent && !pinned
      ? [...scope, ...chat.mirrors].sort((a, b) => a.created - b.created)
      : chat.threadNotes.size
        ? [...scope.filter((p) => !chat.threadNotes.has(p)), ...chat.threadNotes].sort(
            (a, b) => a.created - b.created,
          )
        : scope
  const asides = inbox.human.messages.filter((p) => p.channel === channel)
  const timeline = asides.length
    ? [...baseTimeline, ...asides].sort((a, b) => a.created - b.created)
    : baseTimeline
  const [revision, followRevision] = useState<{ key: string; job: string }>()
  function recordGuidance(text: string, job?: string) {
    if (job) followRevision({ key, job })
    if (rowDraft && rowDraft.body.trim() === text && team.posting(rowDraft))
      void team.acknowledge(rowDraft)
  }
  function jump(post: Update) {
    find('')
    toggle(false)
    inbox.visit({ channel: post.channel, parent: post.parent ?? post.id, focus: post.id })
  }
  // Confirmed goals belong after the operator's reply in the conversation.
  const comparisons = open || pinned ? inbox.comparisons.byMessage : inbox.comparisons.timeline
  const [activityFilter, filterActivity] = useState<ActivityFilter>()
  function changeActivity(next: ActivityFilter) {
    filterActivity(next)
    // The exception for a quoted message ends when the reader selects a new view.
    if (inbox.location?.focus?.startsWith('work-')) inbox.visit({ channel, parent })
  }
  const messages: (Update | ActivityMessage)[] =
    !checkout || pinned
      ? timeline
      : channelTimeline(
          timeline,
          comparisons,
          search ? 'search' : activityFilter,
          inbox.location?.focus,
        )
  const query = search.toLowerCase()
  const visible = messages.filter(
    (p) =>
      !relays.echoes.has(p) &&
      (search || pinned || !handoffs.receipts.has(p)) &&
      ((search && !relays.echoes.has(p)) ||
        pinned ||
        p.id === inbox.location?.focus ||
        !(open ? relays.echoes : relays.supporting).has(p)) &&
      !(privateChat && p.author === 'Factory' && p.body === 'Discussion finished after 1 turns.') &&
      (!open || p.id === parent || p.parent === parent || chat.threadNotes.has(p)) &&
      (!pinned || p.pinned) &&
      (!query ||
        [
          p.body,
          p.sessionResult,
          ...('activity' in p ? [p.activity.role, p.activity.stage] : []),
          ...(comparisons.get(p)?.map((link) => link.ticket.title + ' ' + link.label) ?? []),
          p.author,
          p.ci?.name,
          p.ci?.repo,
          p.github?.title,
          p.github?.repo,
          p.finding?.priority,
          p.finding?.owner,
          p.finding?.resolution,
        ]
          .join(' ')
          .toLowerCase()
          .includes(query)),
  )
  // Old journal timestamps can put a finding before its session. Anchor
  // the thread without changing reply order or restoring a filtered root.
  if (open) {
    const index = visible.indexOf(open)
    if (index > 0) {
      visible.splice(index, 1)
      visible.unshift(open)
    }
  }
  const inFlight = !!current?.following && !!live && !live.canceled
  const latestEntry = inFlight ? current.entries.at(-1) : undefined
  const stream =
    inFlight &&
    team.stream &&
    !current.entries.some(
      (e) =>
        e.teamUpdate?.human &&
        e.teamUpdate.job === current.job &&
        e.teamUpdate.replyTo === live?.root.id &&
        e.teamUpdate.body === team.stream,
    ) &&
    !visible.some(
      (p) =>
        p.task === current.id &&
        p.reply?.type === 'note' &&
        p.reply.update.job === current.job &&
        p.body.trim() === team.stream,
    )
      ? team.stream
      : undefined
  const composing = latestEntry?.kind === 'assistant' && !!latestEntry.streaming && !!stream
  const active = live?.root.channel === channel
  const inDiscussion = active && (!open || open.id === (live.root.parent ?? live.root.id))
  const previousReply =
    inDiscussion && live.previous !== undefined
      ? previousAssignment(live, posts, tasks)?.reply
      : undefined
  const guiding =
    inDiscussion &&
    !isGroup(live) &&
    team.canGuide &&
    !live.canceled &&
    (live.limit === null || live.turns + 1 < live.limit)
  const stopReply = live && (
    <Button
      size="xs"
      variant="ghost"
      disabled={live.canceled && !team.retryStop}
      onClick={team.cancel}
    >
      <Square />
      {team.retryStop
        ? 'Retry stop'
        : live.canceled
          ? 'Stopping…'
          : live.limit === 1
            ? 'Stop reply'
            : 'Stop discussion'}
    </Button>
  )
  const filtered = !!search || pinned
  // Keep one renderer for this visit. Crossing the size threshold while a
  // message is focused must not remount its controls or lose the scroll anchor.
  const visit = JSON.stringify([
    channel,
    parent,
    search,
    pinned,
    inbox.location?.focus,
    activityFilter?.details,
    activityFilter?.agent,
  ])
  const historyMode = useRef<{ visit: string; virtual: boolean } | undefined>(undefined)
  const virtualHistory =
    historyMode.current?.visit === visit ? historyMode.current.virtual : visible.length > 144
  useLayoutEffect(() => {
    if (visible.length) historyMode.current = { visit, virtual: virtualHistory }
    else historyMode.current = undefined
  }, [visit, virtualHistory, visible.length])
  const lastVisible = visible.at(-1)
  const liveInline =
    live &&
    (live.turns === 0
      ? lastVisible?.id === live.root.id ||
        (lastVisible?.reply?.type === 'note' &&
          !!lastVisible.reply.update.human &&
          lastVisible.reply.update.job === live.job &&
          lastVisible.reply.update.replyTo === live.root.id)
      : isGroup(live) && lastVisible?.parent === live.root.id && relays.inline.has(lastVisible))
  // The stored parent still controls navigation, follow-up routing and receipts.
  // An uninterrupted conversation only needs the ordinary message gutter.
  function inlineExchange(index: number) {
    const post = visible[index]
    const previous = visible[index - 1]
    if (filtered || !post || !previous || post.channel !== channel || previous.channel !== channel)
      return false
    const aside = previous.reply?.type === 'note' && previous.reply.update
    if (
      aside &&
      aside.human &&
      aside.kind === 'social' &&
      previous.author === post.author &&
      post.task === aside.source &&
      post.id === 'discussion-' + aside.replyTo + '-' + aside.job &&
      relays.parents.get(post)?.id === aside.replyTo
    )
      return true
    if (relays.parents.get(post) === previous)
      return previous.author === 'You' || relays.inline.has(post)
    return post.author === 'You' && !!post.quoted && matchesQuote(previous, post.quoted)
  }
  const pendingHandoff =
    !filtered &&
    threadGoal &&
    waiting.some(
      (item) =>
        item.kind === 'revision' &&
        item.post.work?.goal === threadGoal.id &&
        item.post.parent === open?.id,
    )
  const reviewer =
    threadGoal &&
    checkout &&
    !filtered &&
    !replyingTo &&
    !rowDraft?.locations?.length &&
    waiting.some(
      (item) =>
        item.kind === 'review' &&
        item.post.work?.goal === threadGoal.id &&
        item.post.parent === open?.id,
    )
      ? threadReviewer(threadGoal, tasks)
      : undefined

  const tail = useRef<Tail | undefined>(undefined)
  useLayoutEffect(() => {
    const scope = JSON.stringify([
      key,
      activityFilter?.agent,
      activityFilter?.details,
      inbox.location?.focus?.startsWith('work-'),
    ])
    const event = arrival(tail.current, scope, filtered ? [] : visible)
    tail.current = event.tail
    if (event.phase !== 'appended' || reducedMotion) return
    const container = conversation.current?.scrollRef.current
    if (!container || container.closest('[data-motion="off"]')) return
    event.ids.forEach((id, i) => {
      const el = container.querySelector<HTMLElement>(
        '.team-timeline article[data-message-id="' + CSS.escape(id) + '"]',
      )
      if (el) {
        el.querySelector('.portrait')?.animate(
          [
            { scale: '.74', rotate: '-7deg', opacity: 0 },
            { scale: '1.07', rotate: '2deg', opacity: 1, offset: 0.64 },
            { scale: '1', rotate: '0deg', opacity: 1 },
          ],
          { duration: 360, delay: i * 45, fill: 'backwards', easing: 'ease-out' },
        )
        el.animate(
          [
            { opacity: 0.15, transform: 'translateY(11px)' },
            { opacity: 1, transform: 'translateY(0)' },
          ],
          {
            duration: 320,
            delay: i * 45,
            fill: 'backwards',
            easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
          },
        )
      }
    })
  })
  function navigate(name: string, id?: string) {
    showChannels(false)
    inbox.visit({ channel: name, parent: id })
    find('')
    toggle(false)
  }
  // Follow a send even when the operator scrolled back to read history.
  // Incoming replies alone should never take control of the scroll position.
  const sentHere = useRef<{ key: string; id: string } | null>(null)
  useLayoutEffect(() => {
    if (revision) {
      if (revision.key !== key || filtered) followRevision(undefined)
      else if (
        visible.some(
          (p) =>
            p.guidance?.reference?.job === revision.job &&
            p.guidance.reference.goal === threadGoal?.id,
        )
      ) {
        followRevision(undefined)
        void conversation.current?.scrollToBottom('instant')
      }
    }
    const sent = sentHere.current
    if (!sent) return
    if (sent.key === key && !visible.some((p) => p.id === sent.id)) return
    sentHere.current = null
    if (sent.key === key) void conversation.current?.scrollToBottom('instant')
  }, [key, visible, revision, filtered, threadGoal])
  const missingMention = ask?.phase === 'local' && draft.trimStart().startsWith('@') && !broadcast
  const holdSend = !!(
    (library.policy?.blocked && ask?.phase === 'ready') ||
    heldTarget ||
    missingMention ||
    ask?.phase === 'blocked' ||
    automatic?.phase === 'unavailable' ||
    (ask?.phase === 'ready' && context?.phase === 'unavailable')
  )
  const postOnly = holdSend || !!quotedGoal || !!waitingForAnswer || ask?.phase === 'ready'
  const confirming = useRef<string | undefined>(undefined)
  // Follow the admission only from the conversation that confirmed it. A
  // late response must never take the operator out of a new conversation.
  const [admission, setAdmission] = useState<
    | { phase: 'idle' }
    | { phase: 'starting'; key: string; post: string; project: string; follow: boolean }
  >({ phase: 'idle' })
  useLayoutEffect(() => {
    if (admission.phase === 'idle') return
    if (admission.project !== repo) {
      setAdmission({ phase: 'idle' })
      return
    }
    const follow = admission.follow && key === admission.key && !filtered
    const destination = [...inbox.comparisons.handoffs].find(
      ([source]) => source.repo === repo && source.id === admission.post,
    )?.[1]
    if (!destination) {
      if (admission.follow && !follow) setAdmission({ ...admission, follow: false })
      return
    }
    setAdmission({ phase: 'idle' })
    if (follow) navigate(destination)
    toast.success('Work started in #' + destination, { position: 'top-right', duration: 2600 })
  })
  function startGoal(goal: NonNullable<typeof chatGoal>, post: TeamPost) {
    const followRoom = !!goal.issue || !privateChat
    if (followRoom)
      setAdmission({ phase: 'starting', key, project: repo, post: post.id, follow: true })
    return goal.start(confirmedGoal(goal.offer, post), configure).then((id) => {
      if (!id && followRoom)
        setAdmission((current) =>
          current.phase === 'starting' && current.post === post.id ? { phase: 'idle' } : current,
        )
      return id
    })
  }
  function respond(choice: 'accept' | 'decline') {
    // Enter can open a review. Only the dialog can authorize a local commit.
    if (choice === 'accept' && chatGoal && !chatGoal.starting) {
      const { state, send } = chatGoal.checkout
      if (state.phase === 'missing' && !chatGoal.checkout.empty) return void send('preview')
      if (state.phase === 'blocked' || state.phase === 'failed') return void send('inspect')
      if ((state.phase === 'ready' || chatGoal.checkout.empty) && chatGoal.setup)
        return chatGoal.setup.open()
    }
    if (
      !chatGoal ||
      chatGoal.starting ||
      (choice === 'accept' && (chatGoal.busy || chatGoal.loading))
    )
      return
    const { answer, root } = chatGoal.offer
    if (choice === 'accept' && retry) {
      if (confirming.current === retry.yes.id) return
      confirming.current = retry.yes.id
      void startGoal(chatGoal, retry.yes)
        .then((id) => {
          if (id && rowDraft) team.discardDraft(rowDraft)
        })
        .finally(() => {
          if (confirming.current === retry.yes.id) confirming.current = undefined
        })
      return
    }
    if (
      (confirming.current === answer.id && !retry) ||
      (rowDraft && ((draft.trim() && typed !== choice) || !team.posting(rowDraft)))
    )
      return
    confirming.current = choice === 'accept' ? answer.id : undefined
    const post = team.post({
      author: 'You',
      channel,
      repo,
      parent: root,
      quoted: quoteReply(answer),
      channelMode: !parent && !privateChat ? 'conversation' : undefined,
      body: draft.trim() || (choice === 'accept' ? 'Yes, go ahead.' : 'Not now.'),
    })
    sentHere.current = { key, id: post.id }
    selectReply(undefined)
    if (rowDraft) void team.acknowledge(rowDraft)
    if (choice === 'accept') void startGoal(chatGoal, post)
  }
  function send(run?: Plan, channelSend = false) {
    if (heldTarget || localMemory.blocked) return
    if (brief !== undefined && rowDraft && !run) {
      if (!team.posting(rowDraft)) return
      const requirements = resolveTeamBrief(
        brief,
        team.posts,
        repo,
        channel,
        parent,
        projectBrief(starterOverview, workbench.desk.data?.experience?.stack),
      )
      const post = team.post({ author: 'You', channel, repo, body: rowDraft.body.trim(), parent })
      sentHere.current = { key, id: post.id }
      requestTeam({ repo, id: post.id, brief: requirements, detected: usesProjectBrief(brief) })
      void team.acknowledge(rowDraft)
      return
    }
    if (personnel && rowDraft && !run) {
      void personnel.apply().then((result) => {
        if (!result) return
        const skillReceipt = personnel.trainingScope
          ? { scope: personnel.trainingScope, label: result }
          : undefined
        const post = team.post({
          author: 'You',
          channel,
          repo,
          body: rowDraft.body.trim(),
          parent,
          skillReceipt,
        })
        if (!skillReceipt) {
          team.post({ author: 'Factory', channel, repo, body: result, parent: parent ?? post.id })
          toast.success(result)
        }
        sentHere.current = { key, id: post.id }
        if (team.posting(rowDraft)) void team.acknowledge(rowDraft)
      })
      return
    }
    if (rowDraft && memory?.type === 'list') {
      if (team.discardDraft(rowDraft)) localMemory.list()
      return
    }
    if (privateChat && !memoryOnly) {
      if (dm.phase !== 'ready' || interrupted) return
      channelSend = true
      run = dm.plan
    }
    if (run && library.policy?.blocked) {
      toast.error(
        'No available model fits ' +
          library.policy.usage +
          '. Choose another preset in Manage team.',
      )
      return
    }
    if (
      !rowDraft ||
      (run && chatSetup?.profile.state.phase === 'authorizing') ||
      orphan ||
      !draft.trim() ||
      (run && ((!channelSend && team.live) || !checkout)) ||
      !team.posting(rowDraft)
    )
      return
    const root = team.post({
      author: 'You',
      channel,
      repo,
      body: draft.trim(),
      locations: rowDraft.locations,
      localOnly: !run && postOnly ? true : undefined,
      quoted:
        rowDraft.quoted ??
        (run?.thread?.focus === suggested?.id && run?.thread ? suggested : undefined),
      channelMode:
        run && channelSend && !parent && run.askedIn === channel
          ? run === group
            ? 'group'
            : 'conversation'
          : undefined,
      contextIds: run?.thread && !run.after ? run.thread.messages.map((m) => m.id) : undefined,
      parent: run ? run.thread?.parent : parent,
    })
    sentHere.current = { key, id: root.id }
    selectReply(undefined)
    if (rowDraft.answerTo) steering.select({ phase: 'idle' })
    if (
      run &&
      channelSend &&
      !memory &&
      !root.quoted &&
      boardIntent(
        root.body,
        agents.map((a) => a.name),
      )
    ) {
      void board.manage(root.id).then((receipt) => {
        if (!receipt) {
          toast.error('Board change unconfirmed. Check the board before trying again.')
          return
        }
        team.post({
          repo,
          channel,
          author: receipt.author,
          body: receipt.body,
          parent: root.parent ?? root.id,
          boardReply: receipt.post,
          boardLinks: receipt.issues,
        })
      })
      void team.acknowledge(rowDraft)
      return root
    }
    if (run) {
      if (channelSend) {
        // A manually opened thread uses exactly the excerpts the operator selected.
        if (!parent && run.askedIn === channel)
          run = {
            ...run,
            channelHistory: channelHistory(
              repo,
              channel,
              posts,
              relays,
              run.thread?.parent,
              board.board,
              issueRoom,
              root.body,
            ),
          }
        if (!team.channelSend(root, run)) toast.error('Message posted. The agent could not start.')
      } else team.discuss(root, run)
      plan({ phase: 'closed' })
      // Preserve the reply button and scroll offset that opened this thread.
      if (!run.thread) navigate(channel, privateChat || run.askedIn ? undefined : root.id)
      else {
        find('')
        toggle(false)
      }
    }
    const decision = localMemory.decision
    if (
      memory &&
      decision &&
      !root.quoted &&
      decision.phase !== 'rejected' &&
      decision.phase !== 'choose' &&
      decision.phase !== 'list'
    ) {
      void workbench
        .run({
          type: 'remember',
          post: root.id,
          expected: root.body,
          target: decision.phase === 'save' ? undefined : decision.original.id,
        })
        .then((saved) => {
          team.recordMemory(root, confirmedMemory(decision, saved?.experience?.preferences))
        })
    }
    void team.acknowledge(rowDraft)
    return root
  }
  function row(p: Update | ActivityMessage, index: number) {
    if ('activity' in p) {
      const prior = visible[index - 1]
      const consecutive =
        !!prior &&
        'activity' in prior &&
        prior.ticket.id === p.ticket.id &&
        prior.activity.agent === p.activity.agent &&
        prior.activity.stage === p.activity.stage &&
        !p.activity.to &&
        !p.original &&
        !prior.original &&
        p.created - prior.created < 60000
      return (
        <WorkMessageRow
          focusTarget={p.id === inbox.location?.focus ? target : undefined}
          jumpToOriginal={(seq) =>
            inbox.visit({ channel, parent, focus: workMessageId(p.ticket, seq) })
          }
          actions={<SaveMessage post={p} list={later} />}
          adjacent={
            !!prior &&
            'activity' in prior &&
            prior.ticket.id === p.ticket.id &&
            prior.activity === p.original
          }
          key={p.id}
          message={p}
          links={workLinks}
          consecutive={consecutive}
        />
      )
    }
    if (p === issueRoom?.anchor)
      return (
        <article
          ref={inbox.location?.focus === p.id ? target : undefined}
          key={p.id}
          data-message-id={p.id}
          aria-label={'Issue work · ' + issueRoom.issue}
          className="min-w-0 px-3"
        >
          <ComparisonLinks
            issueRoom
            filter={activityFilter}
            change={changeActivity}
            links={comparisons.get(p)}
            replying={replying ? leadTicket?.id : undefined}
          />
        </article>
      )
    const handoff = inbox.comparisons.handoffs.get(p)
    const task = p.issue
      ? linkedTask(tasks, repo, p.task)
      : tasks.find((t) => t.id === p.task && t.repo === repo)
    const brief = p.guidance?.brief
    const decisionLink = p.guidance?.decision
    const deliveryGoal =
      decisionLink &&
      p.repo === repo &&
      control.goals.find((g) => g.repo === repo && g.id === decisionLink.goal)
    const questionFor = steering.questions.get(p)
    const saved = p.discussion
    const item = pendingItems.get(p)
    const queued = item?.phase === 'queued' ? item.request : undefined
    const paused = item && (item.phase === 'paused' || item.phase === 'uncertain')
    const finding = p.finding
    const fix = finding?.fix
    const automated = !!p.guidance || !!p.work || !!p.issue || !!p.reply
    const thread = inbox.following.get(threadKey(p.channel, p.id))
    const receipt = filtered ? p : (handoffs.sessions.get(p) ?? p)
    const work = receipt.work
    const focused = p.id === inbox.location?.focus || receipt.id === inbox.location?.focus
    const summary = receipt.reviewSummary
    const requestKind =
      !filtered && open && p.channel === channel ? requests.get(receipt) : undefined
    const finalReview =
      requestKind === 'review' && threadGoal && threadGoal.id === work?.goal
        ? threadGoal
        : undefined
    const mirror = p.channel !== channel || chat.threadNotes.has(p)
    const prior = visible[index - 1]
    // Keep explicit quotes available when filtering or visiting an older reply.
    const adjacent =
      !filtered && !mirror && prior && prior.channel === p.channel && prior.repo === p.repo
    const showQuote = p.quoted && !(adjacent && matchesQuote(prior, p.quoted))
    const inline = !mirror && inlineExchange(index)
    const social = p.reply?.type === 'note' && p.reply.state === 'conversation'
    const nested = !!p.parent && !privateChat && !mirror && !inline && !social
    const linked = nested && !filtered && (prior?.id === p.parent || prior?.parent === p.parent)
    const branch = {
      'data-branch': nested ? (linked ? 'joined' : 'detached') : undefined,
      'data-continues':
        (nested && visible[index + 1]?.parent === p.parent && !inlineExchange(index + 1)) ||
        undefined,
    }
    const rail = nested && <span aria-hidden className="reply-rail" />
    if (p.delivery) {
      const deliveryRow = (card: React.ReactNode) => (
        <div key={p.id} className="team-delivery-row" {...branch}>
          {rail}
          {card}
        </div>
      )
      const update = p.delivery
      const goal = control.goals.find((g) => g.id === update.goal && g.repo === repo)
      const root = goal && goalThread(goal)
      const agentThread =
        root && posts.some((post) => post.id === root && post.channel === 'goals' && !post.parent)
          ? () => navigate('goals', root)
          : undefined
      if (
        !open &&
        !filtered &&
        !focused &&
        (update.phase === 'working' || update.phase === 'ready')
      ) {
        return deliveryRow(
          <article
            aria-label={'Delivery · ' + update.title}
            className="team-delivery flex min-w-0 items-center"
          >
            <Button
              variant="ghost"
              size="sm"
              className="flex min-w-0 justify-start gap-2 text-xs text-muted-foreground"
              onClick={() => jump(p)}
            >
              <Target className="text-primary" />
              <span className="truncate text-foreground">{update.title}</span>
              <ChangingText>{update.label}</ChangingText>
              <ArrowUpRight className="ml-auto" />
            </Button>
            {agentThread && (
              <Button
                variant="ghost"
                size="xs"
                className="shrink-0 text-primary"
                onClick={agentThread}
              >
                #goals
              </Button>
            )}
          </article>,
        )
      }
      return deliveryRow(
        <article
          ref={focused ? target : undefined}
          data-jump={focused || undefined}

          tabIndex={-1}
          aria-label={'Delivery · ' + update.title}
          className="team-delivery min-w-0 rounded-lg border bg-card p-3 text-card-foreground"
        >
          <DeliveryReply
            turnControl={
              checkout && goal && update.task?.job && update.task.job === goal.steps.at(-1)?.job ? (
                <TurnControl goal={goal} control={control} />
              ) : undefined
            }
            update={update}
            history={
              goal && (
                <>
                  <CycleArtifacts
                    compact
                    key={goal.cycle}
                    goal={goal}
                    tasks={tasks}
                    actions={checkout ? demoActions : undefined}
                  />
                  <ReviewTrail goal={goal} tasks={tasks} show={show} />
                </>
              )
            }
            expandedNotes={chat.threadNotes}
            show={show}
            open={() => openGoal(update.goal)}
            thread={agentThread}
          />
        </article>,
      )
    }
    if (p.builder) {
      const request = p.builder.phase === 'approval'
      const root = p.parent ?? p.id
      const review = open?.id === root && !filtered ? activeReview(p, threadGoal) : undefined
      const date = new Date(p.created)
      return (
        <article
          className="team-builder"
          data-builder={p.builder.phase}
          key={p.id}
          ref={focused ? target : undefined}
          data-jump={focused || undefined}
        >
          {!review && (
            <div className="team-builder-line">
              <Route aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <strong>{p.body.split('\n')[0]}</strong>
                {p.builder.phase !== 'thread' && (
                  <div>
                    {p.builder.handoff} · {p.builder.access} · Cycle {p.builder.cycle}
                  </div>
                )}
              </div>
              <time title={date.toLocaleString()}>
                {date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              </time>
              {!p.parent && (
                <FollowThread following={!!thread} change={(enabled) => inbox.follow(p, enabled)} />
              )}
              {!open && (
                <Button
                  size="xs"
                  variant={request ? 'secondary' : 'ghost'}
                  onClick={() => inbox.visit({ channel, parent: root, focus: p.id })}
                >
                  {request ? 'Review handoff' : 'Open thread'}
                </Button>
              )}
            </div>
          )}
          {review && (
            <PaneBoundary name="review" close={backToChannel}>
              <BuilderReview key={review.proposal?.id} goal={review} control={control} />
            </PaneBoundary>
          )}
        </article>
      )
    }
    const authors =
      !privateChat &&
      task?.source === 'Codex' &&
      task.goalRole &&
      p.reply?.type === 'note' &&
      task.job === p.reply.update.job
        ? agents.filter(
            (a) =>
              a.id === (task.profileId || builtins[task.goalRole!]) &&
              a.name === p.author &&
              (!a.repo || a.repo === repo),
          )
        : []
    const recipient = authors.length === 1 ? authors[0] : undefined
    const profileId =
      p.author === 'You' || p.author === 'Factory'
        ? undefined
        : pool.find(
            (a) =>
              a.id ===
                (relays.recipients.get(p.id) ?? recipient?.id ?? task?.profileId ?? person?.id) &&
              a.name === p.author,
          )?.id
    const exchange = chat.exchanges.get(p) ?? relays.exchanges.get(p)
    const original = relays.parents.get(p)
    const specialty = p.triageIssue
      ? 'Board triage'
      : exchange?.[0].channelMode === 'group' &&
        original &&
        pool.find((a) => a.id === relays.recipients.get(p.id) && a.name === p.author)?.jobTitle
    const humanAside = p.reply?.type === 'note' && p.reply.update.human ? p.reply.update : undefined
    const quote = humanAside
      ? scope.find((row) => row.id === humanAside.replyTo && row !== prior)
      : inline || social
        ? undefined
        : (chat.quotes.get(p) ??
          relays.quotes.get(p) ??
          (adjacent && prior === original ? undefined : original))
    const timestamp = new Date(p.created)
    const replies = repliesByParent.get(p.id) ?? []
    const noteCount = replies.filter((row) => relays.supporting.has(row)).length
    const replyCount = replies.length - noteCount
    const root =
      !privateChat && p.parent && !open ? scope.find((item) => item.id === p.parent) : undefined
    if (p.author === 'Factory' && !automated && !p.triageIssue)
      return (
        <p className="team-note" key={p.id}>
          {p.body}
        </p>
      )
    const directReply = !!exchange && prior === quote && p.reply?.type === 'note'
    const answers = chat.answers.get(p)
    const nextIsAnswer = !open && answers?.length === 1 && answers[0] === visible[index + 1]
    const preview = !social && exchange && (
      <ExchangePreview
        key={JSON.stringify([repo, p.parent, p.id, exchange[0].id])}
        rows={exchange}
        selected={p}
        quotes={chat.exchanges.has(p) ? chat.quotes : relays.parents}
        jump={jump}
      />
    )
    const discussion =
      !mirror &&
      task?.handoff?.discussion &&
      p.parent &&
      (p.reply?.type === 'note'
        ? p.reply.update.job === task.job
        : p.id === 'discussion-' + task.handoff.discussion + '-' + task.job)
    const attached = !!root && !filtered && (prior?.id === root.id || prior?.parent === root.id)
    const heading =
      mirror &&
      (!task?.goal || prior?.delivery?.goal !== task.goal) &&
      (prior?.channel !== p.channel ||
        prior.parent !== p.parent ||
        new Date(prior.created).toDateString() !== timestamp.toDateString())
    const body = p.guidance?.displayText ?? p.guidance?.text ?? p.body
    const references =
      !mirror && p.repo === repo && !p.github && !p.branch && !p.ci
        ? resolveLinks(workLinks, body, p.boardLinks, 'markdown')
        : undefined
    const message = (
      <article
        key={p.id}
        ref={focused ? target : undefined}
        data-jump={focused || undefined}
        tabIndex={focused ? -1 : undefined}
        data-chat-receipt={
          !mirror && (p.reply?.type === 'note' || p.id.startsWith('discussion-')) ? p.id : undefined
        }
        data-chat={p.reply?.type === 'note' || discussion || undefined}
        data-message-id={p.id}
        className={nested ? 'team-message reply' : 'team-message'}
        {...branch}
      >
        {rail}
        <div className="portrait" data-person={p.author}>
          {p.author === 'You' && p.reply?.type !== 'note' ? (
            <UserRound aria-hidden size={16} />
          ) : (
            <Profile id={profileId} preview>
              <Portrait name={task ? taskRole(task) : p.author} />
            </Profile>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <header className="team-message-heading">
            <div className="team-byline">
              <Profile id={profileId}>
                <strong>{p.author}</strong>
              </Profile>
              {specialty && (
                <span className="min-w-0 truncate text-xs text-muted-foreground" title={specialty}>
                  {specialty}
                </span>
              )}
              {mirror && task && p.reply?.type === 'note' && p.reply.update.kind === 'handoff' ? (
                p.author !== taskRole(task) && (
                  <span className="chat-role" data-role={taskRole(task)}>
                    {taskRole(task)}
                  </span>
                )
              ) : social ? null : p.reply ? (
                <Badge
                  variant="secondary"
                  data-note={p.reply.type === 'note' ? p.reply.update.kind : p.reply.type}
                >
                  {p.reply.type === 'result'
                    ? 'Result'
                    : p.reply.type === 'steering'
                      ? (p.reply.blockerId ? 'Blocker answered' : 'Guidance sent') +
                        (task ? ' → ' + sessionCode(task.id) : '')
                      : p.reply.answeredBy
                        ? 'Answered'
                        : p.reply.update.kind}
                </Badge>
              ) : finding ? (
                <Badge variant={finding.priority === 'Urgent' ? 'destructive' : 'secondary'}>
                  {finding.priority}
                </Badge>
              ) : (
                !discussion &&
                task?.source !== 'Codex' &&
                p.task && <Badge variant="secondary">{task?.source || 'Session'}</Badge>
              )}
              {brief ? (
                <Button
                  size="xs"
                  variant="ghost"
                  className="chat-session"
                  title={'Open ' + brief.title + ' transcript'}
                  onClick={() => show(brief, 'Transcript')}
                >
                  <FileCode2 />
                  {p.guidance?.status}
                </Button>
              ) : (
                p.guidance && <Badge variant="outline">{p.guidance.status}</Badge>
              )}
              {p.guidance?.check && (
                <Badge
                  variant="outline"
                  className={p.guidance.check === 'Passed' ? 'text-emerald-300' : 'text-amber-300'}
                >
                  {p.guidance.check}
                </Badge>
              )}
              {p.guideRecipient && (
                <Badge variant="outline" className="max-w-full truncate">
                  Guidance → {p.guideRecipient}
                </Badge>
              )}
              {receipt.phase && (receipt === p || receipt.phase !== 'Handed off') && (
                <span data-work={receipt.phase}>{receipt.phase}</span>
              )}
              {directReply && quote && (
                <Pressable
                  className="quoted-note"
                  type="button"
                  title={quote.body}
                  onClick={() => jump(quote)}
                >
                  <CornerDownRight size={12} /> {quote.author}
                  <span className="sr-only">{quote.body}</span>
                </Pressable>
              )}
              <MessageTime timestamp={timestamp} />
              {p.localOnly && (
                <span
                  className="text-xs text-muted-foreground"
                  title="Excluded from automatic agent context"
                >
                  Local note
                </span>
              )}
              {(directReply ||
                (!quote &&
                  relays.parents.has(p) &&
                  (!inline ||
                    (exchange?.length !== 2 && exchange?.[0].channelMode !== 'group')))) &&
                preview}

              {discussion && task && !inline && (
                <Button
                  variant="ghost"
                  size="xs"
                  className="chat-session"
                  title={'Open transcript for ' + p.author}
                  onClick={() => show(task, 'Transcript', p.reply || discussion ? p : undefined)}
                >
                  <FileCode2 />
                  {p.reply ? 'Transcript' : 'Open'} {sessionCode(task.id)}
                </Button>
              )}
              {p.pinned && <Pin size={12} aria-label="Pinned" />}
              {p.reaction && <ThumbsUp size={12} aria-label="Acknowledged" />}
            </div>
            {!humanAside && (
              <div className="team-row-actions" data-compact={compact || undefined}>
                <MessageActions compact={menu}>
                  {discussion && task && inline && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      title={'Open transcript for ' + p.author}
                      onClick={() => show(task, 'Transcript', p)}
                    >
                      <FileCode2 />
                      <span className="team-action-label">Open {sessionCode(task.id)}</span>
                    </Button>
                  )}
                  {open &&
                    !mirror &&
                    !privateChat &&
                    p.parent === parent &&
                    p.body.trim() &&
                    !rowDraft?.answerTo && (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        title="Reply to this message"
                        disabled={!!pending}
                        onClick={() => {
                          const quote = quoteReply(p)
                          if (rowDraft) {
                            if (!team.editDraft(destination, draft, undefined, quote)) return
                          } else selectReply({ location: inbox.location, quote })
                          requestAnimationFrame(() =>
                            composer.current?.focus({ preventScroll: true }),
                          )
                        }}
                      >
                        <CornerDownRight />
                        <span className="team-action-label">Reply to this message</span>
                      </Button>
                    )}
                  {recipient && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      title={'Ask ' + p.author + ' about this update'}
                      onClick={() => {
                        const dest = { repo, channel: directChannel(recipient) }
                        const old = team.drafts.find((d) => d.id === draftId(dest))
                        if (
                          old ||
                          !team.editDraft(
                            dest,
                            '> ' + p.body.split(/[\r\n\u2028\u2029]+/).join('\n> ') + '\n\n',
                          )
                        ) {
                          toast.info('Kept your existing conversation draft.')
                        }
                        navigate(dest.channel)
                        requestAnimationFrame(() => composer.current?.focus())
                      }}
                    >
                      <MessagesSquare />
                      <span className="team-action-label">Ask {p.author} about this update</span>
                    </Button>
                  )}
                  {mirror && task && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      title="Open transcript"
                      onClick={() =>
                        show(task, 'Transcript', p.reply || discussion ? p : undefined)
                      }
                    >
                      <FileCode2 />
                      <span className="team-action-label">Transcript {sessionCode(task.id)}</span>
                    </Button>
                  )}
                  <SaveMessage post={p} list={later} />
                  {!automated && (
                    <Button
                      title={p.pinned ? 'Unpin message' : 'Pin message'}
                      variant="ghost"
                      size="icon-xs"
                      aria-pressed={!!p.pinned}
                      aria-disabled={team.pinPending(p)}
                      onKeyDown={(event) => {
                        if (event.repeat && (event.key === 'Enter' || event.key === ' '))
                          event.preventDefault()
                      }}
                      onClick={(event) => {
                        if (event.detail <= 1) team.change(p, { pinned: !p.pinned })
                      }}
                    >
                      <Pin />
                      <span className="team-action-label">{p.pinned ? 'Unpin' : 'Pin'}</span>
                    </Button>
                  )}
                  {!automated && (
                    <Button
                      size="xs"
                      variant="ghost"
                      className="team-reaction"
                      title="Acknowledge"
                      aria-pressed={!!p.reaction}
                      onClick={() => team.change(p, { reaction: !p.reaction })}
                    >
                      <ThumbsUp />
                      <span className="team-action-label">
                        {p.reaction ? 'Acknowledged' : 'Acknowledge'}
                      </span>
                    </Button>
                  )}
                  {!automated && !!eligible.length && (
                    <Button
                      size="xs"
                      variant="ghost"
                      title="Create acceptance check"
                      onClick={() => review(p)}
                    >
                      <ClipboardCheck />
                      <span className="team-action-label">Check</span>
                    </Button>
                  )}
                  <Button
                    size="xs"
                    variant="ghost"
                    title="Delegate with thread context"
                    onClick={() => {
                      try {
                        start(delegate(p, posts, team.posts))
                      } catch {
                        toast.error('Reopen the original Team message before delegating.')
                      }
                    }}
                  >
                    <ArrowUpRight />
                    <span className="team-action-label">Delegate</span>
                  </Button>
                  {!privateChat &&
                    checkout &&
                    !automated &&
                    !p.parent &&
                    !saved &&
                    p.author === 'You' &&
                    savedRoots.has(p.id) && (
                      <Button
                        size="xs"
                        variant="ghost"
                        title="Discuss thread"
                        disabled={!!team.live}
                        onClick={() => {
                          const thread = existingThread(p, team.posts, repo, channel)
                          if (thread) plan(thread)
                        }}
                      >
                        <MessagesSquare />
                        <span className="team-action-label">Discuss thread</span>
                      </Button>
                    )}
                  {checkout &&
                    !automated &&
                    p.author !== 'Factory' &&
                    savedRoots.has(p.parent ?? p.id) && (
                      <Button
                        size="xs"
                        variant="ghost"
                        title="Create delivery goal from thread"
                        onClick={() => {
                          const thread = threadSelection(p, team.posts)
                          if (thread) propose(thread)
                          else
                            toast.error('Reopen the original Team message before planning a goal.')
                        }}
                      >
                        <Target data-icon="inline-start" />
                        <span className="team-action-label">Plan goal</span>
                      </Button>
                    )}
                  {canReference(p) && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      title="Save to Knowledge"
                      aria-label="Save to Knowledge"
                      onClick={() => curate(referenceDraft(p, visible, crypto.randomUUID()))}
                    >
                      <BookPlus />
                      <span className="team-action-label">Save to Knowledge</span>
                    </Button>
                  )}
                  {!p.parent && (
                    <FollowThread
                      following={!!thread}
                      change={(enabled) => inbox.follow(p, enabled)}
                      label
                    />
                  )}
                </MessageActions>
                {!!thread?.unread.length && (
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() =>
                      inbox.visit({ channel, parent: p.id, focus: thread.unread[0].id })
                    }
                  >
                    {thread.unread.length} unread
                  </Button>
                )}
                {mirror && (
                  <Button
                    size="xs"
                    variant="ghost"
                    data-reply=""
                    title="Open delivery thread"
                    onClick={() => jump(p)}
                  >
                    <MessageCircle />
                    <span className="team-reply-label">Thread</span>
                  </Button>
                )}
                {!open && !mirror && !privateChat && (
                  <Button
                    size="xs"
                    variant="ghost"
                    data-reply=""
                    title="Reply to thread"
                    onClick={(event) => replyTo(p, event.currentTarget)}
                  >
                    <MessageCircle />
                    {replies.length ? (
                      [
                        replyCount && replyCount + (replyCount === 1 ? ' reply' : ' replies'),
                        noteCount && noteCount + (noteCount === 1 ? ' note' : ' notes'),
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    ) : (
                      <span className="team-reply-label">Reply</span>
                    )}
                  </Button>
                )}
              </div>
            )}
          </header>
          {showQuote && p.quoted && (
            <ReplyTarget quote={p.quoted} jump={resolveQuote(p.quoted, p.parent)} />
          )}
          {quote && !directReply && !(adjacent && prior === quote && !preview) && (
            <div className="flex min-w-0 items-center gap-1">
              <QuotedNote note={quote} open={jump} />
              {preview}
            </div>
          )}
          {!social && !inline && !quote && !showQuote && !mirror && root && !attached && (
            <Button
              size="xs"
              variant="ghost"
              className="thread-context"
              onClick={() => navigate(channel, root.id)}
            >
              <CornerDownRight />
              <span className="truncate">
                {root.author} · {root.body}
              </span>
            </Button>
          )}
          {work?.following && (
            <p className="truncate text-xs text-muted-foreground">
              {shift.blocked.has(p) || steering.byAgent.has(work) ? (
                'Needs input'
              ) : (
                <WorkActivity task={work} name={p.author} />
              )}
            </p>
          )}
          {p.guidance && (
            <div className="text-xs text-muted-foreground wrap-anywhere">{p.guidance.label}</div>
          )}
          {p.reply?.type === 'result' && p.sessionResult ? (
            <SessionResult text={p.sessionResult} preview={p.body} searching={!!search} />
          ) : p.ci ? (
            <CiSource topic={p.ci} body={p.body} inspect={inspectGitHub} />
          ) : p.branch ? (
            <BranchSource
              topic={p.branch}
              repair={
                inspectBranch && open?.id === p.id && savedRoots.has(p.id)
                  ? { post: p, posts: team.posts, fix: inbox.location?.fix }
                  : undefined
              }
              body={p.body}
              inspect={p.repo === repo ? inspectBranch : undefined}
            />
          ) : p.github ? (
            <GitHubSource topic={p.github} body={p.body} inspect={inspectGitHub} />
          ) : (
            <WorkMessage
              references={references}
              mode={work?.following ? 'streaming' : 'static'}
              isAnimating={!!work?.following}
              animated={!reducedMotion && !!work?.following}
            >
              {body}
            </WorkMessage>
          )}
          {!mirror &&
            checkout &&
            task?.job &&
            task.repo === repo &&
            (p.id === 'discussion-' + task.handoff?.discussion + '-' + task.job ||
              (p.reply?.type === 'result' && p.reply.job === task.job) ||
              (p.reply?.type === 'note' && p.sessionResult && p.reply.update.job === task.job)) && (
              <ReplyActivity
                key={task.job}
                task={task}
                inspect={() => show(task, 'Transcript', p)}
              />
            )}
          <Reactions items={p.reactions ?? inbox.human.reactions.get(p)} />
          {checkout && !mirror && p.repo === repo && p.author === 'You' && p.skillReceipt && (
            <SkillNotice {...p.skillReceipt} />
          )}
          {checkout && !mirror && p.repo === repo && p.author === 'You' && p.memoryReceipt && (
            <MemoryNotice receipt={p.memoryReceipt} />
          )}
          {checkout &&
            !mirror &&
            task?.job &&
            p.id === 'discussion-' + task.handoff?.discussion + '-' + task.job &&
            task.entries.map(
              (e, i) =>
                e.skill && (
                  <SkillNotice
                    key={i}
                    scope={e.skill.scope}
                    label={
                      'Installed ' +
                      e.skill.name +
                      ' · ' +
                      (e.skill.scope === 'project' ? 'Project' : 'Global') +
                      ' skill'
                    }
                  />
                ),
            )}
          {references && <WorkCards links={references.links} />}
          {checkout && !mirror && p.boardReply && !references?.links.length && (
            <Button size="xs" variant="outline" onClick={() => board.open()}>
              Open board
              <ArrowUpRight />
            </Button>
          )}
          {checkout && !mirror && handoff && (
            <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              Follow the team in
              <Button size="xs" variant="link" className="px-0" onClick={() => navigate(handoff)}>
                #{handoff} <ArrowUpRight />
              </Button>
            </div>
          )}
          {checkout && !mirror && comparisons.has(p) && (
            <ComparisonLinks
              filter={activityFilter}
              change={changeActivity}
              links={comparisons.get(p)}
              replying={replying ? leadTicket?.id : undefined}
              openThread={open ? undefined : jump}
            />
          )}
          {p.sessionResult && p.reply?.type === 'note' && !mirror && (
            <SessionResult text={p.sessionResult} searching={!!search} />
          )}
          {p.guidance?.moment && p.repo === repo && !mirror && (
            <ArtifactFile
              key={p.guidance.moment.file.id}
              file={p.guidance.moment.file}
              task={p.guidance.moment.source}
              context={p.guidance.moment.label}
              startAt={p.guidance.moment.at}
            />
          )}
          {work &&
            work.repo === repo &&
            !mirror &&
            (finalReview ? (
              <div className="scroll-fade-y max-h-44 overflow-y-auto empty:hidden">
                <CycleArtifacts
                  key={work.job}
                  goal={finalReview}
                  tasks={tasks}
                  actions={checkout ? demoActions : undefined}
                />
              </div>
            ) : (
              <ArtifactList compact key={work.job} items={turnArtifacts(work)} />
            ))}
          {requestKind === 'revision' &&
            !mirror &&
            threadGoal &&
            work &&
            threadGoal.id === work.goal && (
              <RevisionRequest
                goal={threadGoal}
                task={work}
                control={control}
                available={!!checkout && connection?.runnerStatus?.phase !== 'unavailable'}
                edit={() => show(work, 'Review')}
                team={{ confirmed: (job) => followRevision({ key, job }) }}
              />
            )}
          {checkout &&
            !mirror &&
            !filtered &&
            threadGoal &&
            work?.job &&
            work.goalRole === 'Reviewer' &&
            work.goal === threadGoal.id &&
            work.repo === repo && (
              <ThreadRecheck
                goal={threadGoal}
                job={work.job}
                tasks={tasks}
                pending={!!finalReview}
                control={control}
                show={show}
                openGoal={openGoal}
              />
            )}
          {p.guidance?.offer && open && !mirror && !filtered && (
            <PromoteGuide
              key={p.guidance.offer.request.job}
              offer={p.guidance.offer}
              control={control}
            />
          )}
          {summary && requestKind !== 'revision' && (
            <Button
              variant="ghost"
              size="xs"
              className="mt-1 max-w-full flex-wrap h-auto justify-start whitespace-normal"
              onClick={() => openGoal(summary.goal)}
              title="Open goal and compare reviews"
            >
              <ClipboardCheck />
              {summary.label}
              <ArrowUpRight />
            </Button>
          )}
          {decisionLink && deliveryGoal && (
            <DecisionHistory
              goal={deliveryGoal}
              receipt={decisionLink.receipt}
              tasks={tasks}
              inspect={(task) => show(task, 'Transcript')}
            />
          )}
          {p.guidance?.reference && p.repo === repo && (
            <CheckHistory
              guide={p.guidance}
              repo={repo}
              goals={control.goals}
              tasks={tasks}
              show={show}
            />
          )}
          {!nextIsAnswer && <NoteReplies replies={answers} open={jump} />}
          {p.repo === repo && openSource && !!p.locations?.length && (
            <div className="flex flex-wrap gap-1 py-1">
              {p.locations.map((ref) => (
                <Button
                  variant="outline"
                  size="xs"
                  key={ref}
                  className="max-w-full"
                  title={'Open ' + ref + ' in Codebase'}
                  onClick={() => openSource(ref)}
                >
                  <FileCode2 />
                  <bdi className="truncate font-mono">{ref}</bdi>
                </Button>
              ))}
            </div>
          )}
          {queued && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span role="status">Reply queued · {saved?.speakers[0].agent.name}</span>
              <Button variant="ghost" size="xs" onClick={() => team.cancelReply(queued)}>
                Cancel reply
              </Button>
            </div>
          )}
          {saved && paused && (
            <div className="my-2 flex flex-wrap items-center gap-2 rounded-md border px-2 py-1.5 text-xs">
              <span className="min-w-0 flex-1 basis-44 break-words">
                {item.name} ·{' '}
                {saved.status.phase === 'uncertain'
                  ? 'Unconfirmed. Check Sessions before retrying.'
                  : saved.limit === 1
                    ? 'Reply paused'
                    : 'Discussion paused'}
                {saved.limit !== 1 && ` · Turn ${saved.turns + 1}`}
                {saved.limit !== null && saved.limit > 1 && ` of ${saved.limit}`} · Read-only
              </span>
              <Button
                size="xs"
                variant="outline"
                disabled={!checkout || !!team.live}
                onClick={() => {
                  team.resume(p, repo)
                  inbox.visit(item.location)
                }}
              >
                {saved.status.phase === 'uncertain'
                  ? saved.limit === 1
                    ? 'Retry reply'
                    : 'Retry discussion'
                  : saved.limit === 1
                    ? 'Resume reply'
                    : 'Resume discussion'}
              </Button>
              <Button size="xs" variant="ghost" onClick={() => team.dismiss(p)}>
                Dismiss
              </Button>
            </div>
          )}
          {finding?.resolution && (
            <div className="my-1 border-l-2 pl-2 text-sm whitespace-pre-wrap break-words">
              <strong>
                {finding.status === 'Resolved' ? 'Resolution' : 'Resolution notes'} ·{' '}
              </strong>
              {finding.resolution}
            </div>
          )}
          <div className="team-tools team-links">
            {finding?.owner && (
              <span className="truncate text-xs text-muted-foreground">{finding.owner}</span>
            )}
            {fix && (
              <Button size="xs" variant="ghost" onClick={() => show(fix)}>
                Follow-up {sessionCode(fix.id)} · {finding.progress}
              </Button>
            )}
            {finding?.progress === 'unavailable' && (
              <span className="text-xs text-muted-foreground">Follow-up unavailable</span>
            )}
            {questionFor?.job && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="note-jump"
                aria-pressed={
                  steering.mode.phase === 'answering' &&
                  p.reply?.type === 'note' &&
                  steering.mode.id === p.reply.update.id
                }
                aria-label={'Answer ' + sessionCode(questionFor.id) + ' · ' + p.author}
                disabled={!!pending || !!steering.pending || !!steering.held}
                onClick={() => {
                  steering.choose(questionFor.job!, p)
                  composer.current?.focus({ preventScroll: true })
                }}
              >
                <CornerDownRight />
                <span className="truncate">Answer</span>
                <span className="font-mono text-[11px]">{sessionCode(questionFor.id)}</span>
              </Button>
            )}
            {task && !mirror && !discussion && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => show(task, 'Transcript', p.reply || discussion ? p : undefined)}
              >
                {p.reply ? 'Transcript' : 'Open'}{' '}
                {questionFor ? (
                  <span className="sr-only">{sessionCode(task.id)}</span>
                ) : (
                  sessionCode(task.id)
                )}
              </Button>
            )}
            {p.issue && (
              <Button size="xs" variant="secondary" onClick={() => triage(p.issue!)}>
                View friction
              </Button>
            )}
            {requestKind === 'retry' && checkout && threadGoal && threadGoal.id === work?.goal ? (
              <TurnControl goal={threadGoal} control={control} />
            ) : requestKind === 'inspect' && threadGoal && threadGoal.id === work?.goal ? (
              <Button size="xs" variant="secondary" onClick={() => openGoal(threadGoal.id)}>
                Inspect Builder edits
              </Button>
            ) : finalReview && task ? (
              <Button
                size="xs"
                variant={finalReview.outputGuard?.phase === 'held' ? 'secondary' : 'default'}
                onClick={() => show(task, 'Review')}
              >
                Review delivery
              </Button>
            ) : (
              requestKind !== 'revision' &&
              !p.issue &&
              task &&
              (receipt.phase === 'Review' || receipt.phase === 'Blocked') && (
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => show(task, receipt.phase === 'Review' ? 'Review' : 'Commands')}
                >
                  {receipt.phase === 'Review' ? 'Review delivery' : 'Investigate'}
                </Button>
              )
            )}
          </div>
        </div>
      </article>
    )
    return (
      <Fragment key={p.id}>
        {heading && (
          <Button variant="ghost" size="xs" className="chat-link" onClick={() => jump(p)}>
            <Target />
            <span className="truncate">{task?.handoff?.topic || task?.title || 'Open thread'}</span>
            <span>#{p.channel}</span>
            <ArrowUpRight />
          </Button>
        )}
        {message}
      </Fragment>
    )
  }
  const workingPeople = new Set(
    pool
      .filter(
        (a) =>
          (!!checkout &&
            workbench.desk.project === repo &&
            workingOn(workbench.desk.data?.tickets ?? [], a.id)) ||
          chat.live.some((p) => p.work && belongsTo(p.work, a)) ||
          (current && belongsTo(current, a)),
      )
      .map((a) => a.id),
  )
  const roomButton = (name: string) => (
    <Button
      key={name}
      title={inbox.comparisons.rooms.get(name)?.anchor.body}
      aria-current={name === channel ? 'page' : undefined}
      variant={name === channel ? 'secondary' : 'ghost'}
      onClick={() => {
        if (channelsOpen) channelButton.current?.focus({ preventScroll: true })
        navigate(name)
      }}
    >
      <Hash />
      <span className="truncate">{name}</span>
      <ChannelUnread inbox={inbox} channel={name} />
      {live?.root.channel === name ||
      ['researching', 'building'].includes(
        inbox.comparisons.rooms.get(name)?.ticket.phase ?? '',
      ) ? (
        <i />
      ) : team.drafts.some((d) => d.repo === repo && d.channel === name) ? (
        <small>Draft</small>
      ) : null}
    </Button>
  )
  const dmButton = (a: (typeof pool)[number]) => (
    <Profile id={a.id} key={a.id} asChild>
      <Button
        variant={channel === directChannel(a) ? 'secondary' : 'ghost'}
        aria-current={channel === directChannel(a) ? 'page' : undefined}
        title={'Message ' + a.name}
        data-profile-id={a.id}
        aria-description={[
          a.jobTitle ?? agentRole(a),
          ...(a.expertise ?? []),
          excluded.has(a.id) ? 'Off project' : null,
        ]
          .filter(Boolean)
          .join(' · ')}
        onClick={() => {
          navigate(directChannel(a))
          requestAnimationFrame(() => composer.current?.focus())
        }}
      >
        <Portrait name={agentRole(a)} />
        <span className="min-w-0 truncate text-left">
          {a.name}
          {(a.role || excluded.has(a.id)) && (
            <span className="team-profile-role block truncate">
              {excluded.has(a.id) ? 'Off project' : (a.jobTitle ?? a.role)}
            </span>
          )}
        </span>
        {workingPeople.has(a.id) ? (
          <i title="Working" />
        ) : team.drafts.some((d) => d.repo === repo && d.channel === directChannel(a)) ? (
          <small>Draft</small>
        ) : null}
      </Button>
    </Profile>
  )
  const starred = [
    ...channels.filter((name) => favorites.has(name)).map(roomButton),
    ...pool.filter((a) => favorites.has(directChannel(a))).map(dmButton),
  ]
  return (
    <ProfileDirectory
      library={library}
      key={repo}
      people={pool}
      working={workingPeople}
      tickets={
        checkout && workbench.desk.project === repo ? workbench.desk.data?.tickets : undefined
      }
      skills={workbench.desk.project === repo ? workbench.desk.data?.experience?.skills : undefined}
      excluded={excluded}
      message={(a) => {
        navigate(directChannel(a))
        requestAnimationFrame(() => composer.current?.focus())
      }}
    >
      <div className="team-page">
        <EditorSplit name="team">
          <aside
            ref={channelsRef}
            className="team-channels"
            data-expanded={channelsOpen}
            onKeyDown={(event) => {
              if (channelsOpen && event.key === 'Escape') {
                event.stopPropagation()
                showChannels(false)
                channelButton.current?.focus()
              }
            }}
          >
            <Button
              ref={channelButton}
              size="sm"
              variant="ghost"
              className="room-picker"
              aria-expanded={channelsOpen}
              onClick={() => showChannels((value) => !value)}
            >
              <Hash />
              Channels
              <ChevronDown />
            </Button>
            <h3 className="room-heading">
              <span className="truncate" title={repo}>
                {checkout?.split('/').pop() || repo.split('/').pop() || 'Team'}
              </span>
            </h3>
            {checkout && (
              <ProjectPeople
                agents={pool}
                library={library}
                label="Manage team"
                repo={repo}
                request={teamRequest?.repo === repo ? teamRequest : undefined}
                onRequestHandled={() => requestTeam(undefined)}
              />
            )}
            {openBoard && (
              <Button size="sm" variant="ghost" className="room-board" onClick={openBoard}>
                <ClipboardCheck />
                Board
              </Button>
            )}
            <WaitingForYou key={repo} inbox={inbox} items={waiting} open={jump} />
            <PendingReplies
              key={'replies:' + repo}
              items={[...pendingItems.values()]}
              visit={inbox.visit}
              focus={inbox.location?.focus}
            />
            <Following inbox={inbox} />
            {viewFixes && (
              <Button
                className="room-fixes"
                size="sm"
                variant="ghost"
                aria-label="Project fixes"
                title="Project fixes"
                onClick={viewFixes}
              >
                <GitBranch />
                Project fixes
              </Button>
            )}
            <Drafts
              team={team}
              repo={repo}
              posts={posts}
              jump={(channel, parent) => {
                navigate(channel, parent)
                requestAnimationFrame(() => composer.current?.focus())
              }}
            />
            {checkout && workbench.desk.data && (
              <Button
                size="sm"
                variant="ghost"
                disabled={workbench.desk.phase === 'writing'}
                onClick={() => workbench.openMemory()}
              >
                <Brain /> Team memory
              </Button>
            )}
            <CatchUp
              key={repo}
              posts={
                later.items.size && checkout
                  ? channelTimeline(posts, inbox.comparisons.timeline, 'search')
                  : posts
              }
              list={later}
              visit={(location) => {
                filterActivity(undefined)
                find('')
                toggle(false)
                inbox.visit(location)
              }}
              room={(name) =>
                name.startsWith('@')
                  ? '@' + (pool.find((a) => directChannel(a) === name)?.name ?? 'Direct message')
                  : '#' + name
              }
            />
            {starred.length > 0 && (
              <>
                <div className="channel-label">Favorites</div>
                {starred}
              </>
            )}
            <div className="channel-label">
              Channels
              <Button size="icon-xs" variant="ghost" title="New channel" onClick={() => add(true)}>
                <Plus />
              </Button>
            </div>
            {channels.filter((name) => !favorites.has(name)).map(roomButton)}
            {pool.some((person) => !favorites.has(directChannel(person))) && (
              <div className="channel-label">Direct messages</div>
            )}
            {pool.filter((person) => !favorites.has(directChannel(person))).map(dmButton)}
          </aside>
          <div className="thread-workspace" data-split={(!!open && !privateChat) || undefined}>
            <EditorSplit name="thread">
              <div>
                {open && !privateChat && (
                  <ChannelOverview
                    rows={scope}
                    replies={repliesByParent}
                    selected={open}
                    visit={replyTo}
                    back={backToChannel}
                  >
                    {progress && progress.goal === threadGoal && (
                      <ThreadProgress
                        key={JSON.stringify([repo, progress.goal.id, progress.goal.cycle])}
                        data={progress}
                        show={(task) => show(task, 'Transcript')}
                        open={() => openGoal(progress.goal.id)}
                      />
                    )}
                  </ChannelOverview>
                )}
              </div>
              <section
                className="team-conversation"
                ref={pane}
                onKeyDownCapture={(event) => {
                  if (
                    event.target === composer.current &&
                    event.altKey &&
                    event.key === 'ArrowUp' &&
                    !event.ctrlKey &&
                    !event.metaKey &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing &&
                    recentTrigger.current &&
                    !draft &&
                    !pending
                  ) {
                    event.preventDefault()
                    event.stopPropagation()
                    if (!event.repeat) recentTrigger.current.click()
                  }
                }}
              >
                <header>
                  {open && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title="Back to channel"
                      onClick={backToChannel}
                    >
                      <ArrowLeft />
                    </Button>
                  )}
                  <div className="team-location">
                    <h3 title={'#' + channel}>
                      {privateChat ? (
                        <Profile id={person?.id}>
                          <ChangingText>{person?.name || 'Profile unavailable'}</ChangingText>
                        </Profile>
                      ) : open ? (
                        <Popover key={key}>
                          <PopoverTrigger asChild>
                            <Button
                              size="xs"
                              variant="ghost"
                              aria-label={'Thread · #' + channel + ', show details'}
                              className="team-topic max-w-full px-0 text-[inherit]"
                            >
                              <span className="truncate">Thread · #{channel}</span>
                              <ChevronDown />
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent
                            aria-label="Thread details"
                            align="start"
                            collisionPadding={10}
                            className="max-w-[calc(100vw-20px)] motion-reduce:animate-none"
                          >
                            <div className="flex items-center gap-2 text-xs">
                              <strong className="truncate">{open.author}</strong>
                              <time className="shrink-0 text-muted-foreground">
                                {Number.isFinite(new Date(open.created).getTime())
                                  ? new Date(open.created).toLocaleString()
                                  : 'Time unavailable'}
                              </time>
                            </div>
                            <p
                              tabIndex={0}
                              className="max-h-[min(36dvh,16rem)] overflow-auto whitespace-pre-wrap wrap-anywhere"
                            >
                              {open.body}
                            </p>
                            <small className="text-muted-foreground">
                              Esc in the composer returns to #{channel}
                            </small>
                          </PopoverContent>
                        </Popover>
                      ) : (
                        <>
                          <ChangingText>{'#' + channel}</ChangingText>
                          {issueRoom && (
                            <span className="ml-2 text-xs font-normal text-muted-foreground">
                              {repo.split('/').at(-1)}
                            </span>
                          )}
                        </>
                      )}
                    </h3>
                    {issueRoom && !open ? (
                      <Pressable
                        type="button"
                        className="block max-w-full truncate text-left text-xs text-muted-foreground hover:text-foreground hover:underline"
                        title={'Jump to work · ' + issueRoom.anchor.body}
                        onClick={() => inbox.visit({ channel, focus: issueRoom.anchor.id })}
                      >
                        {issueRoom.ticket.boardSnapshot?.title ?? issueRoom.ticket.title}
                      </Pressable>
                    ) : (
                      <small title={repo}>
                        {privateChat && person?.jobTitle ? person.jobTitle + ' · ' : ''}
                        {repo}
                      </small>
                    )}
                  </div>
                  {privateChat && person && <ProfileRuntime person={person} />}
                  {!parent && !privateChat && (
                    <RecentAnswers
                      key={'answers:' + key}
                      trigger={recentTrigger}
                      rows={recent}
                      open={replyTo}
                      compact={compact}
                    />
                  )}
                  {!parent && (
                    <UnreadMenu
                      key={key}
                      inbox={inbox}
                      channel={channel}
                      open={(post) => {
                        if (
                          !privateChat &&
                          post.parent &&
                          scope.some((row) => row.id === post.parent && !row.parent)
                        )
                          return jump(post)
                        find('')
                        toggle(false)
                        inbox.visit({ channel, focus: post.id })
                      }}
                    />
                  )}
                  <span ref={setHeaderJump} className="contents" />
                  <label className="team-search">
                    <Search />
                    <Input
                      type="search"
                      aria-label="Search messages"
                      placeholder="Search messages…"
                      value={search}
                      onChange={(e) => find(e.target.value)}
                    />
                  </label>
                </header>
                <RoomTools
                  key={'tools:' + key}
                  people={agents}
                  active={workingPeople}
                  starred={favorites.has(channel)}
                  star={() => star(channel)}
                  pinned={pinned}
                  pins={
                    scope.filter(
                      (p) =>
                        p.pinned &&
                        !relays.echoes.has(p) &&
                        (!open ||
                          p.id === parent ||
                          p.parent === parent ||
                          chat.threadNotes.has(p)),
                    ).length
                  }
                  switchTab={(next) => {
                    find('')
                    toggle(next)
                  }}
                  direct={privateChat}
                />
                {checkout && !(retry && showOffer) && <ProjectError />}
                {issueRoom && !parent && !filtered && (
                  <div className="border-b px-3 py-1">
                    <ActivityControls
                      ticket={issueRoom.ticket}
                      filter={activityFilter}
                      change={changeActivity}
                    />
                  </div>
                )}
                {board.managing && (
                  <p className="team-banner text-xs" role="status">
                    Checking the board…
                  </p>
                )}
                {!privateChat && !issueRoom && !filtered && !parent && (
                  <OnShift rows={shift.rows} messages={shift.messages} open={jump} />
                )}
                {origin && threadGoal && (
                  <div className="team-banner">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() =>
                        inbox.visit({
                          channel: origin.channel,
                          parent: origin.root,
                          focus: 'delivery-' + threadGoal.id,
                        })
                      }
                    >
                      <ArrowLeft data-icon="inline-start" />
                      Return to source thread
                    </Button>
                    <span className="truncate">#{origin.channel}</span>
                  </div>
                )}
                {filtered && (
                  <div className="team-filters">
                    <span role="status">
                      {visible.length} {pinned ? 'pinned ' : ''}
                      {visible.length === 1 ? 'message' : 'messages'}
                    </span>
                    <Button size="xs" variant="ghost" onClick={() => navigate(channel, parent)}>
                      <X />
                      Clear filters
                    </Button>
                  </div>
                )}
                <Conversation
                  contextRef={conversation}
                  resize={reducedMotion || virtualHistory ? 'instant' : 'smooth'}
                  key={JSON.stringify([channel, parent, search, pinned, inbox.location?.focus])}
                  initial={inbox.location?.focus ? false : 'instant'}
                  className="min-h-0"
                >
                  <ConversationContent
                    className={
                      'team-timeline grid gap-0 p-0' +
                      (visible.length && !filtered && !open ? ' team-chat-bottom' : '')
                    }
                  >
                    {!visible.length && (
                      <div className="team-welcome">
                        {pinned || search ? (
                          'No matching messages'
                        ) : privateChat ? (
                          <>
                            {person && (
                              <Profile id={person.id}>
                                <Portrait name={agentRole(person)} />
                              </Profile>
                            )}
                            <h2>{person ? 'Message ' + person.name : 'Profile unavailable'}</h2>
                            {person && (
                              <>
                                <p>{profileInfo(person).description}</p>
                                <Profile id={person.id}>
                                  <span className="text-sm text-primary">View profile</span>
                                </Profile>
                              </>
                            )}
                          </>
                        ) : (
                          <>
                            <div className="team-crew">
                              {agents.slice(0, 4).map((a) => (
                                <Portrait key={a.id} name={agentRole(a)} />
                              ))}
                            </div>
                            {pendingRequest && checkout && channel === 'general' ? (
                              <>
                                <h2>{pendingRequest.title}</h2>
                                <p>{pendingRequest.detail}</p>
                                <Button
                                  variant="outline"
                                  onClick={() =>
                                    inbox.visit({
                                      channel: pendingRequest.post.channel,
                                      focus: pendingRequest.post.id,
                                      parent: pendingRequest.post.channel.startsWith('@')
                                        ? undefined
                                        : pendingRequest.post.parent,
                                    })
                                  }
                                >
                                  Continue in chat <ArrowUpRight />
                                </Button>
                              </>
                            ) : (
                              <FirstChat
                                channel={channel}
                                connected={!!checkout}
                                repo={repo}
                                setup={chatSetup}
                                draft={draft}
                                insert={(body) => {
                                  set(body)
                                  composer.current?.focus()
                                }}
                              />
                            )}
                          </>
                        )}
                      </div>
                    )}
                    {virtualHistory ? (
                      <VirtualMessages
                        rows={visible}
                        renderRow={row}
                        focus={inbox.location?.focus}
                        channel={channel}
                        inbox={!parent && !filtered ? inbox : undefined}
                      />
                    ) : !parent && !filtered && !inbox.location?.focus ? (
                      <ChannelHistoryRows
                        rows={visible}
                        renderRow={row}
                        inbox={inbox}
                        channel={channel}
                      />
                    ) : (
                      visible.map(row)
                    )}
                    {open && !filtered && (
                      <OnShift
                        thread
                        rows={chat.threadLive}
                        open={(p) => show(p.work!, 'Transcript')}
                      />
                    )}
                    {inDiscussion && !filtered && (
                      <article
                        data-live-reply=""
                        className={
                          privateChat || liveInline ? 'team-message' : 'team-message reply'
                        }
                        data-branch={privateChat || liveInline ? undefined : 'detached'}
                      >
                        {!privateChat && !liveInline && <span aria-hidden className="reply-rail" />}
                        <div className="portrait">
                          <Portrait name={agentRole(speaker(live).agent)} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <header className="team-message-heading">
                            <div className="team-byline">
                              <strong>
                                <ChangingText>{speaker(live).agent.name}</ChangingText>
                              </strong>
                              {live.canceled && 'Stopping…'}
                              {live.limit !== 1 && !isGroup(live) && (
                                <span>
                                  Turn {live.turns + 1}
                                  {live.limit !== null && ' of ' + live.limit}
                                </span>
                              )}
                            </div>
                            <div className="team-row-actions">
                              {current && (
                                <Button
                                  size="icon-xs"
                                  variant="ghost"
                                  title={'Open transcript ' + sessionCode(current.id)}
                                  aria-label={'Open transcript ' + sessionCode(current.id)}
                                  onClick={() => show(current)}
                                >
                                  <FileCode2 />
                                </Button>
                              )}
                              {stopReply}
                            </div>
                          </header>
                          {!privateChat &&
                            !liveInline &&
                            (previousReply || visible.at(-1)?.id !== live.root.id) && (
                              <QuotedNote note={previousReply || live.root} open={jump} />
                            )}
                          {current && !live.canceled && (
                            <ReplyActivity
                              task={current}
                              inspect={() => show(current, 'Transcript')}
                            />
                          )}
                          {stream && !(isGroup(live) && live.turns > 0) && (
                            <WorkMessage mode="streaming" isAnimating animated={!reducedMotion}>
                              {stream}
                            </WorkMessage>
                          )}
                        </div>
                      </article>
                    )}
                    {issueRoom &&
                      (!parent || parent === issueRoom.anchor.id) &&
                      !filtered &&
                      (issueRoom.ticket.qaBrowser ||
                        !!issueRoom.ticket.comparisonBrowsers?.length) && (
                        <div className="min-w-0 px-3 py-1" key={issueRoom.ticket.id}>
                          <BrowserPreviews ticket={issueRoom.ticket} />
                        </div>
                      )}
                  </ConversationContent>
                  {!filtered && !inbox.location?.focus && <FollowReplies />}
                  {!virtualHistory && !parent && !filtered && inbox.location?.focus && (
                    <ChannelReadMarker inbox={inbox} channel={channel} />
                  )}
                  {open && !filtered && <ThreadReadMarker inbox={inbox} root={open} />}
                  {/* Keep the jump control clear of approval and reply actions, even on a phone. */}
                  {headerJump &&
                    createPortal(
                      <ConversationScrollButton
                        aria-label="Latest message"
                        title="Latest message"
                        size="icon-sm"
                        variant="ghost"
                        className="static translate-x-0"
                      />,
                      headerJump,
                    )}
                </Conversation>
                {chatSetup &&
                  (!!visible.length ||
                    filtered ||
                    privateChat ||
                    (checkout && !!pendingRequest && channel === 'general')) && (
                    <ChatConnection setup={chatSetup} connected={!!checkout} repo={repo} />
                  )}
                {!filtered && (
                  <ComposerPresence
                    key={'presence:' + key}
                    ticket={
                      !parent && !workbench.desk.missedReads && workbench.desk.phase !== 'error'
                        ? issueRoom?.ticket
                        : undefined
                    }
                    speaker={inDiscussion && !live.canceled ? speaker(live).agent.name : undefined}
                    task={current}
                    streaming={composing}
                  />
                )}
                <div className="team-composer">
                  {live && (!inDiscussion || filtered) && (
                    <div
                      className="team-banner"
                      data-presence-session={
                        !live.canceled && current?.following ? current.id : undefined
                      }
                    >
                      <Button
                        size="xs"
                        variant="ghost"
                        className="min-w-0 flex-1 justify-start overflow-hidden"
                        title={live.root.body}
                        onClick={() =>
                          navigate(
                            live.root.channel,
                            live.root.parent ??
                              (live.limit === 1 || live.askedIn ? undefined : live.root.id),
                          )
                        }
                      >
                        {!live.canceled && composing && (
                          <TypingIndicator name={speaker(live).agent.name} session={current?.id} />
                        )}
                        {live.limit !== 1 && !isGroup(live) && (
                          <span className="shrink-0 tabular-nums">
                            {live.limit === null
                              ? 'Turn ' + (live.turns + 1)
                              : live.turns + 1 + '/' + live.limit}
                          </span>
                        )}
                        <span className="truncate">
                          {live.limit === 1
                            ? speaker(live).agent.name + ' · ' + live.root.body.slice(0, 90)
                            : speaker(live).agent.name +
                              ' · ' +
                              (live.team || live.root.body.slice(0, 90))}
                        </span>
                      </Button>
                      {stopReply}
                    </div>
                  )}
                  {guiding && !orphan && (
                    <DiscussionDirection
                      key={key}
                      live={live}
                      draft={draft}
                      pending={!!pending}
                      send={() => rowDraft && team.guide(live, rowDraft)}
                    />
                  )}
                  {open && !quotedGoal && (checkout || steering.held) && (
                    <TeamSteer
                      key={'steer:' + key}
                      control={steering}
                      focus={() => composer.current?.focus({ preventScroll: true })}
                      draft={pending ? '' : draft}
                      sent={(text) => {
                        // The receipt itself is a journal reply. Only clear the exact
                        // matching draft while the same thread and job are active.
                        if (
                          rowDraft &&
                          rowDraft.body.trim() === text.trim() &&
                          team.posting(rowDraft)
                        )
                          void team.acknowledge(rowDraft)
                      }}
                    />
                  )}
                  {open && !threadGoal && !privateChat && !rowDraft?.answerTo && !direct.length && (
                    <DeliveryDirection
                      key={'deliveries:' + key}
                      control={control}
                      from={{ repo, channel, root: open.id }}
                      ids={chat.deliveries.map((d) => d.goal)}
                      draft={pending ? '' : draft}
                      locations={rowDraft?.locations}
                      sent={recordGuidance}
                    />
                  )}
                  {open &&
                    threadGoal &&
                    !quotedGoal &&
                    !rowDraft?.answerTo &&
                    !direct.length &&
                    !threadGoal.proposal && (
                      <GoalDirection
                        key={'goal:' + key + ':' + threadGoal.id}
                        control={control}
                        id={threadGoal.id}
                        pendingHandoff={pendingHandoff}
                        review={
                          reviewer && sendReviewNote
                            ? { task: reviewer, send: sendReviewNote }
                            : undefined
                        }
                        draft={pending ? '' : draft}
                        locations={rowDraft?.locations}
                        sent={recordGuidance}
                      />
                    )}
                  {possibleDuplicate && (
                    <p role="status" className="px-3 text-xs text-muted-foreground">
                      A matching post already exists. Check the thread before posting again or
                      discard this copy in Drafts.
                    </p>
                  )}
                  {orphan && (
                    <p role="status" className="px-3 text-xs">
                      Thread unavailable. Open Drafts to move your reply.
                    </p>
                  )}
                  {pending?.phase === 'retry' && (
                    <div role="alert" className="flex items-center gap-1 px-3 text-xs">
                      Post not confirmed. Draft retained.
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => team.retryDraft(pending.draft)}
                      >
                        Retry save
                      </Button>
                    </div>
                  )}
                  {!privateChat && unavailable && (
                    <p className="px-3 text-xs text-muted-foreground">{unavailable}</p>
                  )}
                  {privateChat &&
                    !active &&
                    !replying &&
                    !chatGoal &&
                    !memory &&
                    (!person?.jobTitle || interrupted || canQueue || 'reason' in dm) && (
                      <div className="team-direction">
                        <span role="status">
                          {'reason' in dm
                            ? dm.reason
                            : interrupted
                              ? 'Resume or dismiss the interrupted chat first.'
                              : (canQueue ? 'Queue for ' : 'Send to ') +
                                person?.name +
                                ' · Read only in chat. Goals run in isolated copies.'}
                        </span>
                      </div>
                    )}
                  {group && automatic?.phase === 'ready' && automatic.plan === group && (
                    <div className="flex min-w-0 items-center gap-2 px-2 text-xs text-muted-foreground">
                      <span className="min-w-0 flex-1 truncate" role="status" title={audience}>
                        {audience} can weigh in
                      </span>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => {
                          const name = group.speakers[0].agent.name
                          set(
                            '@' +
                              name +
                              ' ' +
                              draft.trimStart().replace(/^@(?:here|channel|everyone)[,\s:]+/i, ''),
                          )
                          requestAnimationFrame(() => composer.current?.focus())
                        }}
                      >
                        Just {group.speakers[0].agent.name}
                      </Button>
                    </div>
                  )}
                  {waitingTarget && automatic && (
                    <ReplyTarget
                      thread={automatic?.phase === 'ready' ? automatic.plan.thread : undefined}
                      quote={waitingTarget.question}
                      after={automatic.phase === 'ready' ? automatic.name : 'earlier reply'}
                      clear={clearContinuation}
                    />
                  )}
                  {link.phase === 'unavailable' && automatic && (
                    <ReplyTarget quote={link.quote} clear={clearContinuation} />
                  )}
                  {suggested && automatic && link.phase === 'linked' && (
                    <ReplyTarget
                      thread={automatic?.phase === 'ready' ? automatic.plan.thread : undefined}
                      quote={suggested}
                      compact={visible.at(-1) === link.answer && !filtered}
                      recipient={automatic.phase === 'ready' ? automatic.name : undefined}
                      jump={() => jump(link.answer)}
                      clear={clearContinuation}
                    />
                  )}
                  {quotedGoal?.phase === 'ready' && (
                    <div className="px-2 text-xs text-muted-foreground" role="status">
                      Read-only reply · No change to the goal
                    </div>
                  )}
                  {replyingTo && !pending && (
                    <ReplyTarget
                      thread={automatic?.phase === 'ready' ? automatic.plan.thread : undefined}
                      quote={replyingTo}
                      recipient={
                        automatic?.phase === 'ready' && relays.recipients.has(replyingTo.id)
                          ? automatic.name
                          : undefined
                      }
                      jump={resolveQuote(replyingTo, parent)}
                      clear={() => {
                        if (!rowDraft || team.editDraft(destination, draft, undefined, null))
                          selectReply(undefined)
                      }}
                    />
                  )}
                  {ask?.phase === 'ready' && (
                    <AskBar
                      key={key}
                      trigger={askButton}
                      queued={!!live}
                      plan={ask.plan}
                      context={context}
                      send={(run) => send(run, true)}
                    />
                  )}
                  {missingMention && (
                    <div className="team-direction" role="status">
                      Choose a matching @agent and add a message, or use Post only.
                    </div>
                  )}
                  {library.policy?.blocked && ask?.phase === 'ready' && (
                    <p role="alert">
                      No available model fits {library.policy.usage}. Choose another preset in
                      Manage team.
                    </p>
                  )}
                  {ask?.phase === 'blocked' && (
                    <div className="team-direction" role="status">
                      {ask.reason} Post stays local.
                    </div>
                  )}
                  {automatic?.phase === 'unavailable' && (
                    <p role="status" className="px-2 text-xs text-muted-foreground">
                      {automatic.reason} Post stays local.
                    </p>
                  )}
                  {personnel?.hint ?? localMemory.hint}
                  {suggestEdit && leadTicket && (
                    <div className="flex flex-wrap items-center gap-2 px-2 py-1 text-xs">
                      <span className="min-w-36 flex-1 wrap-anywhere">
                        {tooLong
                          ? 'Keep your change within 2,000 characters.'
                          : 'Enter sends a chat message. Add this to “' +
                            leadTicket.title +
                            '” to restart with the change.'}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={tooLong || workbench.desk.phase === 'writing'}
                        onClick={sendSuggestion}
                      >
                        Update this goal
                      </Button>
                    </div>
                  )}
                  {adHocQuestion && latestMessage && (
                    <AgentQuestion question={latestMessage.body} hideTitle onPick={pickAnswer} />
                  )}
                  {staleTarget && (
                    <div role="alert" className="flex flex-wrap items-center gap-2 p-2 text-sm">
                      This goal changed. Review your draft before sending.
                      {scopedTarget && leadTicket && (
                        <Button size="sm" onClick={() => targetDraft(scopedTarget)}>
                          Use for {leadTicket.title}
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" onClick={() => targetDraft()}>
                        Just chat
                      </Button>
                    </div>
                  )}
                  {replying && redirection && leadTicket && (
                    <div className="flex min-w-0 flex-wrap items-center gap-2 p-2 text-[13px]">
                      <div className="min-w-36 flex-1 wrap-anywhere" role="status">
                        <p>
                          <strong>{leadName ?? 'Team'}</strong> · {leadTicket.title}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {sameTeam
                            ? 'These specialists are already assigned. No team change is needed.'
                            : specialists
                              ? (specialists.hires.length
                                  ? 'Hire ' +
                                    new Intl.ListFormat('en').format(
                                      specialists.hires.map((a) => a.jobTitle!.toLowerCase()),
                                    )
                                  : 'Use the current specialists') +
                                (leadTicket.phase === 'failed'
                                  ? ' when this goal resumes. It will stay paused.'
                                  : ' for the next handoff. Current work continues.')
                              : tooLong
                                ? 'Keep changes within 2,000 characters.'
                                : pauseChoice
                                  ? pauseChoice.hint
                                  : stopping
                                    ? 'Stop work on this goal.'
                                    : (redirection === 'revise'
                                        ? 'Revise this version and repeat the checks.'
                                        : 'Restart with your updated brief.') +
                                      ' You can stop at any time.'}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={hiring}
                        onClick={() => targetDraft()}
                      >
                        Just chat
                      </Button>
                      <Button
                        size="sm"
                        aria-label={
                          stopping && leadTicket ? workLabel(leadTicket, 'Stop work') : undefined
                        }
                        onClick={answerLead}
                        disabled={!canAnswer || hiring}
                      >
                        {pauseChoice
                          ? pauseChoice.label
                          : stopping
                            ? 'Stop work'
                            : redirection === 'revise'
                              ? 'Send changes'
                              : specialists
                                ? sameTeam
                                  ? 'Keep team'
                                  : hiring
                                    ? 'Updating…'
                                    : 'Update team'
                                : 'Update brief'}
                      </Button>
                    </div>
                  )}
                  {replying && leadReply && (
                    <div className="flex min-w-0 flex-wrap items-center gap-2 p-2 text-[13px]">
                      <div className="min-w-36 flex-1 wrap-anywhere" role="status">
                        <p>
                          <strong className="font-medium">
                            {leadName ? leadName + ' · ' + (manager?.jobTitle ?? 'Lead') : 'Lead'}
                          </strong>{' '}
                          · {parseQuestion(leadReply.question)?.question ?? leadReply.question}
                        </p>
                        {!draft.trim() && (
                          <AgentQuestion
                            question={leadReply.question}
                            hideTitle
                            onPick={pickAnswer}
                          />
                        )}
                        <p className="text-xs text-muted-foreground">
                          {tooLong
                            ? 'Keep your answer within 2,000 characters.'
                            : waitingCommand
                              ? 'Work is already on hold. Answer the question to resume.'
                              : stopping
                                ? 'Cancel this goal without starting another turn.'
                                : leadReply.hint}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        aria-label={
                          stopping && leadTicket ? workLabel(leadTicket, 'Stop work') : undefined
                        }
                        onClick={answerLead}
                        disabled={!canAnswer}
                      >
                        {stopping ? 'Stop work' : 'Reply & resume'}
                      </Button>
                    </div>
                  )}
                  {showOffer && chatGoal && (
                    <ChatGoal goal={chatGoal} reply={respond} typed={typed} retry={!!retry} />
                  )}
                  <MessageBar
                    workLinks={workLinks}
                    goalAction={
                      replying
                        ? {
                            kind:
                              pauseAction === 'pause'
                                ? 'pause'
                                : pauseAction === 'resume'
                                  ? 'continue'
                                  : specialists
                                    ? 'staff'
                                    : stopping
                                      ? 'stop'
                                      : redirection
                                        ? 'steer'
                                        : 'resume',
                            send: answerLead,
                          }
                        : showOffer
                          ? {
                              kind: 'proposal',
                              send: () => {
                                if (typed) respond(typed)
                              },
                            }
                          : undefined
                    }
                    holdSend={holdSend}
                    ask={
                      ask?.phase === 'ready' &&
                      !rowDraft?.answerTo &&
                      !waitingForAnswer &&
                      !possibleDuplicate
                        ? () => askButton.current?.click()
                        : undefined
                    }
                    automatic={
                      automatic?.phase === 'ready'
                        ? {
                            name: automatic.name,
                            queued: !!live,
                            send: () => send(automatic.plan, true),
                          }
                        : undefined
                    }
                    recipients={
                      !privateChat && !orphan && checkout && !team.live
                        ? { repo, agents }
                        : undefined
                    }
                    postOnly={postOnly}
                    direct={
                      privateChat && !memoryOnly && !replying && !typed
                        ? canQueue
                          ? 'queue'
                          : 'send'
                        : undefined
                    }
                    teamAction={brief !== undefined ? 'Plan team' : personnel?.label}
                    memoryList={memory?.type === 'list'}
                    blocked={
                      (chatSetup?.profile.state.phase === 'authorizing' &&
                        !!(automatic || privateChat || ask?.phase === 'ready')) ||
                      heldTarget ||
                      personnel?.blocked ||
                      localMemory.blocked ||
                      (!memoryOnly && privateChat && (dm.phase !== 'ready' || interrupted))
                    }
                    key={'composer:' + key}
                    composer={composer}
                    catalog={{
                      profiles: [...new Set(agents.map((agent) => agent.name))],
                      channels,
                      locations: rowDraft?.locations ?? [],
                    }}
                    draft={draft}
                    edit={set}
                    send={() => send()}
                    back={open ? backToChannel : undefined}
                    compact={compact}
                    status={pending?.phase ?? (savedHere ? 'saved' : 'ready')}
                    orphan={orphan}
                    placeholder={
                      replying
                        ? 'Reply to ' + (leadName || 'the Lead') + '…'
                        : privateChat
                          ? 'Message ' + (person?.name || 'agent') + '…'
                          : waitingForAnswer
                            ? 'Write a decision or post a thread reply…'
                            : open
                              ? 'Reply or @mention an agent…'
                              : issueRoom && leadTicket
                                ? 'Ask the team or steer ' + issueRoom.issue + '…'
                                : 'Message #' + channel + ' or @mention an agent…'
                    }
                    discuss={
                      replying ||
                      showOffer ||
                      privateChat ||
                      team.live ||
                      !checkout ||
                      orphan ||
                      pending
                        ? undefined
                        : () => {
                            const first = agents.find((a) => draft.startsWith('@' + a.name + ' '))
                            if (first) assign(first.name)
                            plan({
                              phase: 'compose',
                              key,
                              context: parent
                                ? threadContext(
                                    repo,
                                    channel,
                                    parent,
                                    posts,
                                    replyingTo,
                                    relays.parents,
                                  )
                                : undefined,
                            })
                          }
                    }
                  />
                </div>
              </section>
            </EditorSplit>
          </div>
        </EditorSplit>
        {reference &&
          reference.repo === repo &&
          library.repo === repo &&
          reference.channel === channel && (
            <TeamKnowledge
              initial={reference}
              library={library}
              visible={visible}
              close={() => curate(undefined)}
            />
          )}
        {(delivery || confirmed) && connection && checkout && (
          <PaneBoundary
            name="goal setup"
            close={() => {
              propose(undefined)
              configure(undefined)
            }}
          >
            <GoalComposer
              onTicket={(id, running) => {
                if (!running) return openTicket(id)
                find('')
                toggle(false)
                const source = confirmed?.source ?? delivery
                if (source)
                  inbox.visit({
                    channel: source.channel,
                    parent: source.root,
                    focus: source.selected,
                  })
              }}
              connection={connection}
              teams={library.pipelines}
              agents={agents}
              control={control}
              thread={delivery}
              quick={!!confirmed}
              seed={confirmed}
              close={() => {
                propose(undefined)
                configure(undefined)
              }}
              started={(goal) => {
                propose(undefined)
                configure(undefined)
                const source = confirmed?.source ?? delivery
                if (!source) return
                find('')
                toggle(false)
                inbox.visit({
                  channel: source.channel,
                  parent: source.root,
                  focus: 'delivery-' + goal.id,
                })
              }}
            />
          </PaneBoundary>
        )}
        {decision && (
          <Decision
            post={decision}
            tasks={eligible}
            close={() => review(undefined)}
            apply={(t, text) => {
              update(t.id, {
                acceptance: [...(t.acceptance || []), { text, done: false, post: decision.id }],
              })
              review(undefined)
              show(t, 'Review')
            }}
          />
        )}
        {adding && (
          <Dialog title="New channel" close={() => add(false)}>
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                const name = String(new FormData(e.currentTarget).get('channel'))
                if (!channels.includes(name))
                  team.post({ repo, channel: name, author: 'Factory', body: 'Channel created' })
                navigate(name)
                add(false)
              }}
            >
              <Input
                name="channel"
                required
                pattern="[a-z0-9_-]{1,32}"
                aria-label="Channel name"
                placeholder="release-planning"
              />
              <Button>Create channel</Button>
            </form>
          </Dialog>
        )}
        {setup.phase !== 'closed' && (
          <DiscussionSetup
            agents={agents}
            pipelines={library.pipelines}
            first={setup.phase === 'thread' ? undefined : lead}
            channel={channel}
            checkout={checkout}
            context={setup.phase === 'compose' ? setup.context : undefined}
            changed={
              setup.phase === 'compose' &&
              (setup.key !== key || JSON.stringify(setup.context) !== JSON.stringify(context))
            }
            topic={setup.phase === 'thread' ? setup.root.body : draft}
            replies={setup.phase === 'thread' ? setup.context : undefined}
            setTopic={set}
            close={() => plan({ phase: 'closed' })}
            run={(proposal) => {
              if (setup.phase === 'compose') {
                if (setup.key !== key || JSON.stringify(setup.context) !== JSON.stringify(context))
                  return
                if (!parent) return send(proposal)
                if (setup.context?.phase === 'ready')
                  send({ ...proposal, repo, thread: setup.context.brief })
                return
              }
              if (
                setup.root.repo === repo &&
                setup.root.channel === channel &&
                checkout &&
                team.discuss(setup.root, proposal, setup.context)
              )
                navigate(channel, setup.root.id)
              plan({ phase: 'closed' })
            }}
          />
        )}
      </div>
    </ProfileDirectory>
  )
}

function ChannelUnread({ inbox, channel }: { inbox: Inbox; channel: string }) {
  const count = inbox.channelUnread.get(channel)?.length
  return count ? (
    <small className="unread-count" aria-label={count + ' unread'}>
      <ChangingText>{count}</ChangingText>
    </small>
  ) : null
}

function FollowThread({
  following,
  change,
  label = false,
}: {
  following: boolean
  change: (enabled: boolean) => void
  label?: boolean
}) {
  const lastTouch = useRef(-Infinity)
  return (
    <Button
      size={label ? 'xs' : 'icon-xs'}
      variant="ghost"
      aria-pressed={following}
      title={following ? 'Unfollow thread' : 'Follow thread'}
      onKeyDown={(event) => {
        if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
      }}
      onClick={(event) => {
        if (event.detail > 1) return
        // Touch click counts can restart at one for each tap.
        if (
          event.nativeEvent instanceof PointerEvent &&
          event.nativeEvent.pointerType === 'touch'
        ) {
          const previous = lastTouch.current
          lastTouch.current = event.timeStamp
          if (event.timeStamp - previous < 500) return
        }
        change(!following)
      }}
    >
      {following ? <BellRing /> : <Bell />}
      {label && <span className="team-action-label">{following ? 'Following' : 'Follow'}</span>}
    </Button>
  )
}
