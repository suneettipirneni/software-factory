import { z } from 'zod'

export const verificationGap = z.enum(['unchecked', 'failed', 'empty', 'masked', 'plan'])
export type VerificationGap = z.infer<typeof verificationGap>

// Fixed descriptions only. Never promote model or command output into instructions.
export const gapReason: Record<VerificationGap, string> = {
  unchecked: 'No passing behavioral check was recorded after the last edit.',
  failed: 'A failing check still needs a successful rerun.',
  empty: 'The test selection ran no cases.',
  masked: 'A combined command obscured a test failure.',
  plan: 'The agent left steps open in its plan.',
}
