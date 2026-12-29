// Projected station labels and faces remain clickable throughout camera moves.
// Try the closest free space above the speaker before docking to the edges.
export type Obstacle = { x: number; y: number; w: number; h: number }
export function bubblePosition(
  width: number,
  height: number,
  x: number,
  y: number,
  w: number,
  h: number,
  avoid: Obstacle[],
) {
  // Reserve the heading and its workload trigger, including compact skin controls.
  const top = width < 580 ? 80 : 98
  const left = Math.max(6, Math.min(width - w - 6, x + (x > width / 2 ? -w - 18 : 18)))
  const bottom = Math.max(top + h, Math.min(height - 64, y - 42))
  const bounded = (x: number) => Math.round(Math.max(6, Math.min(x, width - w - 6)))
  const options = [left, bounded(x - w / 2), 6, width - w - 6]
  for (const edge of [bottom, bottom - 60, top + h, height - 66]) {
    if (edge < top + h || edge > height - 64) continue
    for (const start of options) {
      if (
        avoid.every(
          (r) => r.x + r.w < start || r.x > start + w || r.y + r.h < edge - h || r.y > edge,
        )
      )
        return { left: start, bottom: edge }
    }
  }
  return { left: 6, bottom: top + h }
}
