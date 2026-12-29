import { SlidersHorizontal } from 'lucide-react'
import {
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu'
import { Menu } from '../ui'
import { columns, groups, defaults, type Display, type Group } from './sessionQueue'

export function SessionDisplay({
  display,
  change,
}: {
  display: Display
  change: (next: Display) => void
}) {
  return (
    <Menu
      label="List display"
      trigger={
        <>
          <SlidersHorizontal />
          {display.group === 'None' ? 'Display' : 'By ' + display.group.toLowerCase()}
        </>
      }
    >
      <DropdownMenuLabel>Group by</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={display.group}
        onValueChange={(group) => change({ ...display, group: group as Group })}
      >
        {groups.map((group) => (
          <DropdownMenuRadioItem key={group} value={group}>
            {group}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>Columns</DropdownMenuLabel>
      {columns.map((column) => (
        <DropdownMenuCheckboxItem
          key={column}
          checked={!display.hidden.includes(column)}
          onSelect={(event) => event.preventDefault()}
          onCheckedChange={(on) =>
            change({
              ...display,
              hidden: on ? display.hidden.filter((c) => c !== column) : [...display.hidden, column],
            })
          }
        >
          {column}
        </DropdownMenuCheckboxItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuCheckboxItem
        checked={display.compact}
        onSelect={(event) => event.preventDefault()}
        onCheckedChange={(compact) => change({ ...display, compact })}
      >
        Compact rows
      </DropdownMenuCheckboxItem>
      <DropdownMenuItem onSelect={() => change(defaults)}>Reset display</DropdownMenuItem>
    </Menu>
  )
}
