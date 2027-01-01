import type { Update } from './feed'

export function Reactions({ items }: { items: Update['reactions'] }) {
  if (!items?.length) return null
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {items.map(({ agent, author, body }) => (
        <span
          key={agent ?? author}
          className="inline-flex max-w-full items-center gap-1 rounded-full border bg-muted/50 px-2 py-0.5 text-xs"
          role="img"
          aria-label={author + ' reacted ' + body}
          title={author + ' reacted ' + body}
        >
          {body}
          <span className="truncate text-muted-foreground">{author}</span>
        </span>
      ))}
    </div>
  )
}

export function WorkContext({ original }: { original?: { name: string; text: string } }) {
  if (!original) return null
  return (
    <div className="truncate border-l-2 pl-2 text-xs text-muted-foreground" title={original.text}>
      <strong>{original.name}</strong> · {original.text}
    </div>
  )
}
