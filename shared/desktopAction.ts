import { z } from 'zod'

const coordinate = z.int().min(0).max(32767)
export const desktopAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('screen') }),
  z.strictObject({ action: z.literal('click'), x: coordinate, y: coordinate }),
  z.strictObject({
    action: z.literal('scroll'),
    lines: z
      .int()
      .min(-30)
      .max(30)
      .refine((n) => n !== 0),
  }),
  z.strictObject({
    action: z.literal('type'),
    text: z
      .string()
      .min(1)
      .max(256)
      .regex(/^[^\x00-\x1f\x7f-\x9f\u2028\u2029]+$/),
  }),
  z.strictObject({
    action: z.literal('key'),
    key: z.enum(['return', 'tab', 'escape', 'backspace', 'left', 'right', 'down', 'up', 'space']),
  }),
])
export type DesktopAction = z.infer<typeof desktopAction>
export type DesktopResponse = { text: string; image?: string }

// Only these host-authored messages are safe to return to the agent.
export class ControlError extends Error {}
