import type { Rectangle } from 'electron'

// Keep a resized workspace in place when switching folders. On launch use the
// display's usable area, excluding the menu bar, dock and taskbar.
export function windowBounds(area: Rectangle, existing?: Rectangle) {
  const bounds = existing ?? area
  return {
    ...bounds,
    minWidth: Math.min(bounds.width, 800),
    minHeight: Math.min(bounds.height, 560),
  }
}
