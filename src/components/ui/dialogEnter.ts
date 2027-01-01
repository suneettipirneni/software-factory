export function dialogButtonKeyDown(
  events: EventTarget,
  event: Pick<KeyboardEvent, 'key' | 'repeat' | 'preventDefault' | 'stopPropagation'>,
) {
  if (event.key !== 'Enter') return false
  if (!event.repeat) {
    guardDialogEnter(events)
    return false
  }
  event.preventDefault()
  event.stopPropagation()
  return true
}

// The button may unmount before keyup. Keep the press on the window across focus changes.
export function guardDialogEnter(events: EventTarget) {
  const held = new AbortController()
  const options = { capture: true, signal: held.signal }
  function handle(event: Event) {
    const key = event as KeyboardEvent
    if (key.key !== 'Enter') return
    if (key.type === 'keyup' || !key.repeat) {
      held.abort()
      return
    }
    key.preventDefault()
    key.stopPropagation()
  }
  events.addEventListener('keydown', handle, options)
  events.addEventListener('keyup', handle, options)
  events.addEventListener('blur', () => held.abort(), { signal: held.signal })
}
