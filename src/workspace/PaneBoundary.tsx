import { Component, Suspense, type ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { flushWrites } from './storage'

type Phase = 'ready' | 'failed' | 'saving' | 'unsaved'
type Props = { name: string; children: ReactNode; close: () => void; className?: string }

// A rejected import is cached by React.lazy. Keep navigation and the other
// pane alive while the operator decides whether to reload the application.
export class PaneBoundary extends Component<Props, { phase: Phase }> {
  state: { phase: Phase } = { phase: 'ready' }
  private disposed = false
  static getDerivedStateFromError() {
    return { phase: 'failed' as const }
  }
  componentDidMount() {
    this.disposed = false
  }
  componentWillUnmount() {
    this.disposed = true
  }
  private async reload() {
    if (this.state.phase === 'saving') return
    this.setState({ phase: 'saving' })
    try {
      await flushWrites()
      if (!this.disposed) window.location.reload()
    } catch {
      if (!this.disposed) this.setState({ phase: 'unsaved' })
    }
  }
  render() {
    const { name, children, className, close } = this.props
    const { phase } = this.state
    if (phase === 'ready')
      return (
        <Suspense
          fallback={
            <Skeleton
              role="status"
              aria-label={`Loading ${name}`}
              className={className ?? 'm-3 h-32'}
            />
          }
        >
          {children}
        </Suspense>
      )
    return (
      <Empty className="h-full">
        <EmptyHeader role="alert">
          <EmptyTitle>Couldn’t open {name}</EmptyTitle>
          <EmptyDescription>
            {phase === 'unsaved'
              ? 'Changes could not be saved. Resolve the save warning before reloading.'
              : 'Other views are still available. Reload Factory to get the latest app files. Unsent drafts may be lost.'}
          </EmptyDescription>
        </EmptyHeader>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" size="sm" onClick={close}>
            Dismiss
          </Button>
          <Button size="sm" disabled={phase === 'saving'} onClick={() => void this.reload()}>
            <RefreshCw />
            {phase === 'saving' ? 'Saving…' : 'Reload Factory'}
          </Button>
        </div>
      </Empty>
    )
  }
}
