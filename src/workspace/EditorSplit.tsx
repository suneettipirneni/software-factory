import { SplitPanels } from '@/components/ui/split-panels'
import type { ReactNode } from 'react'
import './panels.css'

// Percentages define the reset position. Pixel minimums keep tools reachable.
const layouts = {
  source: [
    ['Source explorer', 19, 170],
    ['Source viewer', 57, 300],
    ['Task brief', 24, 252],
  ],
  thread: [
    ['Channel overview', 52, 315],
    ['Thread', 48, 400],
  ],
  team: [
    ['Channels', 19, 166],
    ['Conversation', 81, 370],
  ],
  changes: [
    ['File tree', 26, 155],
    ['Diff', 74, 300],
  ],
  git: [
    ['Changed files', 27, 245],
    ['Patch', 73, 330],
  ],
  github: [
    ['GitHub items', 29, 200],
    ['GitHub details', 71, 315],
  ],
  goals: [
    ['Goal list', 23, 190],
    ['Goal details', 77, 350],
  ],
} as const
type Space = keyof typeof layouts
export function EditorSplit({ name, children }: { name: Space; children: ReactNode }) {
  return (
    <SplitPanels name={name} spec={layouts[name]}>
      {children}
    </SplitPanels>
  )
}
