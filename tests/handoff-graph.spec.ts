import { expect, test } from '@playwright/test'
import { cycleSelection, graphTarget, handoffKind } from '../src/components/ui/handoff-edge'

test('operator direction and retry provenance survive a live destination', () => {
  expect(handoffKind('start', undefined, 1, true)).toBeUndefined()
  expect(handoffKind('agent', 1, 2, true)).toBe('retry')
  expect(handoffKind('agent', 2, 2, true)).toBe('active')
  expect(handoffKind('agent', 2, 2, false)).toBe('handoff')
  for (const origin of ['answer', 'revision', 'retry', 'extension'] as const) {
    expect(handoffKind(origin, 1, origin === 'answer' ? 1 : 2, true)).toBe('operator')
  }
  expect(handoffKind('agent', undefined, 2, false)).toBeUndefined()
  expect(handoffKind('agent', 2, 1, true)).toBeUndefined()
  expect(handoffKind('agent', 1, 3, true)).toBeUndefined()
  expect(handoffKind('retry', 3, 2, true)).toBeUndefined()
})

test('cycle selection rejects obsolete menu events and holds history through refresh', () => {
  const current = { phase: 'latest' } as const
  const past = cycleSelection(current, 3, { type: 'select', cycle: 2, observed: 3 })
  expect(past).toEqual({ phase: 'history', cycle: 2 })
  expect(cycleSelection(past, 4, { type: 'refresh' })).toBe(past)
  for (const cycle of [0, 5, 1.5, NaN])
    expect(cycleSelection(past, 4, { type: 'select', cycle, observed: 4 })).toBe(past)
  expect(cycleSelection(past, 4, { type: 'select', cycle: 3, observed: 3 })).toBe(past)
  expect(cycleSelection(past, 4, { type: 'select', cycle: 4, observed: 4 })).toEqual(current)
  expect(cycleSelection(past, 1, { type: 'refresh' })).toEqual(current)
})
test('arrow and boundary keys only move between available nodes', () => {
  const nodes = ['Lead', 'Tester', 'Reviewer']
  expect(graphTarget(nodes, 'Tester', 'Home')).toBe('Lead')
  expect(graphTarget(nodes, 'Tester', 'End')).toBe('Reviewer')
  expect(graphTarget(nodes, 'Tester', 'ArrowRight')).toBe('Reviewer')
  expect(graphTarget(nodes, 'Tester', 'ArrowLeft')).toBe('Lead')
  expect(graphTarget(nodes, 'Lead', 'ArrowLeft')).toBeUndefined()
  expect(graphTarget(nodes, 'Reviewer', 'ArrowRight')).toBeUndefined()
  expect(graphTarget(nodes, 'Builder', 'Home')).toBeUndefined()
  expect(graphTarget(nodes, 'Tester', 'Tab')).toBeUndefined()
})
