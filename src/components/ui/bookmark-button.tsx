import { Bookmark } from 'lucide-react'
import { Button } from './button'
export function BookmarkButton({ saved, toggle }: { saved: boolean; toggle: () => void }) {
  const label = saved ? 'Remove from Later' : 'Save for later'
  return (
    <Button
      size="icon-xs"
      variant="ghost"
      aria-label={label}
      title={label}
      aria-pressed={saved}
      onClick={toggle}
      onKeyDown={(e) => {
        if (e.repeat && ['Enter', ' '].includes(e.key)) e.preventDefault()
      }}
    >
      <Bookmark fill={saved ? 'currentColor' : 'none'} />
    </Button>
  )
}
