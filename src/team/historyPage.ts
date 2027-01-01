type Row = { id: string }
export const pageSize = 48
export type HistoryPage = { phase: 'recent' | 'reading'; first?: string }

export function openHistory(rows: Row[]): HistoryPage {
  return { phase: 'recent', first: rows[Math.max(0, rows.length - pageSize)]?.id }
}

// Only a fresh destination starts at the tail. If a live reconciliation
// removes a reading anchor, keep its neighbours available by showing history.
export function pageStart(rows: Row[], page: HistoryPage) {
  const recent = Math.max(0, rows.length - pageSize)
  if (page.first === undefined) return recent
  return Math.max(
    0,
    Math.min(
      rows.findIndex((row) => row.id === page.first),
      recent,
    ),
  )
}

export function historyPage(
  rows: Row[],
  page: HistoryPage,
  start: number,
  event: 'reveal' | 'follow' | 'reconcile',
): HistoryPage {
  if (!rows.length) return page
  if (event === 'reveal')
    return start ? { phase: 'reading', first: rows[Math.max(0, start - pageSize)].id } : page
  // Drop a whole offscreen page only when the reader is following the tail.
  if (event === 'follow' && page.phase === 'recent' && rows.length - start >= 2 * pageSize)
    return { phase: 'recent', first: rows[rows.length - pageSize].id }
  return rows[start].id === page.first ? page : { ...page, first: rows[start].id }
}
