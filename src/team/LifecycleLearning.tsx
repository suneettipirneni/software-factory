import type { LifecycleHint } from '../../shared/production/lifecycleLearning'

export function LifecycleLearning({ hints }: { hints: LifecycleHint[] }) {
  if (!hints.length) return null
  return (
    <details className="min-w-0 text-xs text-muted-foreground">
      <summary className="cursor-pointer py-1 hover:text-foreground">
        From earlier work · {hints[0].reason}
      </summary>
      <ul className="my-1 grid gap-2 border-l-2 pl-3 wrap-anywhere">
        {hints.map(({ reason, check, changes }) => (
          <li key={reason}>
            <span className="text-foreground">{check}</span>
            <div>
              {reason} · {changes} {changes === 1 ? 'merged change' : 'merged changes'}
            </div>
          </li>
        ))}
      </ul>
    </details>
  )
}
