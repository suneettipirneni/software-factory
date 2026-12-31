import {
  BookOpen,
  CalendarClock,
  Copy,
  Download,
  Ellipsis,
  History,
  Pencil,
  SkipForward,
  Trash2,
} from 'lucide-react'
import { Menu } from '../ui'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { exportMarkdown } from './resourceTools'
import { nextOccurrence } from '../../shared/schedule'
import type { Library, RecordItem } from './library'

type MenuProps = {
  item: RecordItem
  library: Library
  create: (draft: Partial<RecordItem>) => void
  showHistory: (id: string) => void
  setEdit: (item: RecordItem) => void
  setDeleting: (deleting: boolean) => void
}

export function ResourceMenu({
  item,
  library,
  create,
  showHistory,
  setEdit,
  setDeleting,
}: MenuProps) {
  const kind = item.kind
  const auto = kind === 'Automations'
  return (
    <Menu label={'Manage ' + item.name} icon trigger={<Ellipsis />}>
      <DropdownMenuItem
        onSelect={() => {
          setDeleting(false)
          setEdit(item)
        }}
      >
        <Pencil />
        Edit
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={() => {
          setDeleting(false)
          if (kind === 'Agents') return create(item)
          setEdit({
            ...item,
            id: crypto.randomUUID(),
            name: item.name.slice(0, 54) + ' copy',
            enabled: false,
            next: undefined,
          })
        }}
      >
        <Copy /> {kind === 'Agents' ? 'Add colleague with same role' : 'Duplicate'}
      </DropdownMenuItem>
      {kind === 'Agents' && (
        <DropdownMenuItem onSelect={() => create({ kind: 'Playbooks', profile: item.name })}>
          <BookOpen /> Create playbook
        </DropdownMenuItem>
      )}
      {kind === 'Playbooks' && (
        <DropdownMenuItem
          onSelect={() => create({ kind: 'Automations', body: item.id, name: item.name })}
        >
          <CalendarClock /> Schedule playbook
        </DropdownMenuItem>
      )}
      {!auto && (
        <DropdownMenuItem onSelect={() => exportMarkdown(item)}>
          <Download /> Export Markdown
        </DropdownMenuItem>
      )}
      {auto && item.cadence !== 'Once' && item.enabled && !!item.next && (
        <DropdownMenuItem
          disabled={item.next <= Date.now()}
          onSelect={() => {
            if (item.cadence && item.cadence !== 'Once' && item.next) {
              library.save({ ...item, next: nextOccurrence(item.next, item.cadence, Date.now()) })
            }
          }}
        >
          <SkipForward /> Skip next run
        </DropdownMenuItem>
      )}
      {kind === 'Knowledge' && (
        <DropdownMenuItem onSelect={() => showHistory(item.id)}>
          <History />
          Version history
        </DropdownMenuItem>
      )}
      {!['build', 'lead', 'review', 'test'].includes(item.id) && (
        <DropdownMenuItem
          onSelect={() => {
            setEdit(item)
            setDeleting(true)
          }}
        >
          <Trash2 />
          Remove
        </DropdownMenuItem>
      )}
    </Menu>
  )
}
