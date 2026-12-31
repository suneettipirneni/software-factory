import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Board, BoardAction, Issue } from '../../shared/board'
import type { RecordItem } from '../../shared/contracts'
import { useProjectWork } from '../production/ProjectWork'
import { flushWrites, request } from '../workspace/storage'

type Receipt = { author: string; body: string; issues: string[]; post: string }
type Result = { board: Board; receipt?: Receipt }
type Action = BoardAction | { type: 'manage'; post: string } | { type: 'read' }
type Props = {
  project?: string
  agents: RecordItem[]
  active: boolean
  chat: boolean
  syncTriage: (project: string, issues: Issue[]) => void
  openBoard: () => void
  discuss: (issue: Issue) => void
  children: ReactNode
}
type State = {
  project?: string
  board?: Board
  error?: string
  selected?: string
  phase: 'idle' | 'reading' | 'saving' | 'managing'
}
type Controller = {
  board?: Board
  busy: boolean
  error?: string
  submit: (action: BoardAction) => Promise<boolean>
  refresh: () => void
  agents: RecordItem[]
  selected?: string
  select: (id?: string) => void
  discuss: (issue: Issue) => void
  open: (id?: string) => void
  manage: (post: string) => Promise<Receipt | undefined>
  managing: boolean
}
const Context = createContext<Controller | null>(null)
export function useBoard() {
  const board = useContext(Context)
  if (!board) throw Error('Board is unavailable.')
  return board
}

export function BoardProvider({
  project,
  agents,
  active,
  chat,
  openBoard,
  syncTriage,
  discuss,
  children,
}: Props) {
  const { desk } = useProjectWork()
  const [state, set] = useState<State>({ phase: 'idle', project })
  const pending = useRef<{ controller: AbortController; writing: boolean } | undefined>(undefined)
  const current = state.project === project ? state : undefined
  const data = desk.project === project ? desk.data : undefined
  const busy = current?.phase === 'saving' || current?.phase === 'managing'
  useLayoutEffect(() => {
    set({ phase: 'idle', project })
    return () => {
      pending.current?.controller.abort()
      pending.current = undefined
    }
  }, [project])
  async function perform(action: Action): Promise<Result | undefined> {
    if (!project || pending.current?.writing) return
    if (pending.current) {
      if (action.type === 'read') return
      pending.current.controller.abort()
    }
    const token = { controller: new AbortController(), writing: action.type !== 'read' }
    pending.current = token
    set((prev) =>
      !token.writing && prev.board
        ? prev
        : {
            ...prev,
            phase: action.type === 'manage' ? 'managing' : token.writing ? 'saving' : 'reading',
            error: undefined,
          },
    )
    try {
      if (token.writing) await flushWrites()
      if (token.controller.signal.aborted) return
      const result = await request<Result>(
        'board',
        { project, revision: current?.board?.revision, action },
        token.controller.signal,
      )
      if (token.controller.signal.aborted) return
      if (action.type === 'create' || current?.board?.revision !== result.board.revision)
        syncTriage(project, result.board.issues)
      set((prev) =>
        prev.phase === 'idle' && !prev.error && prev.board?.revision === result.board.revision
          ? prev
          : { ...prev, board: result.board, error: undefined, phase: 'idle' },
      )
      return result
    } catch (e) {
      if (!token.controller.signal.aborted)
        set((prev) => ({ ...prev, phase: 'idle', error: (e as Error).message }))
    } finally {
      if (pending.current === token) pending.current = undefined
    }
  }
  const refresh = () => {
    void perform({ type: 'read' })
  }
  useEffect(() => {
    if (!project || (!chat && !active)) return
    refresh()
    const onFocus = () => {
      if (!document.hidden) refresh()
    }
    window.addEventListener('focus', onFocus)
    const timer = active || chat ? setInterval(onFocus, 5500) : undefined
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [project, active, chat, data?.revision])
  function select(id?: string) {
    set((prev) => ({ ...prev, selected: id }))
  }
  return (
    <Context.Provider
      value={{
        board: current?.board,
        busy,
        error: project ? current?.error : 'Open a connected project to use its board.',
        refresh,
        submit: async (action) => !!(await perform(action)),
        selected: current?.selected,
        select,
        agents: agents.filter((a) => !data?.staffing?.excluded.includes(a.id)),
        discuss,
        open(id) {
          select(id)
          openBoard()
        },
        manage: async (post) => (await perform({ type: 'manage', post }))?.receipt,
        managing: current?.phase === 'managing',
      }}
    >
      {children}
    </Context.Provider>
  )
}
