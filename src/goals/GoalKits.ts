export const kits = [
  {
    title: 'Release audit' as const,
    instructions:
      'Identify changes since the most recent release. Prioritize user-facing regressions and recommend whether to ship. Do not publish.',
    checks: [
      'Identify the base revision and scope',
      'Run relevant checks and report their output',
      'Document blockers and a rollback plan',
    ],
  },
  {
    title: 'Reproduce a regression' as const,
    instructions:
      'Trace the reported behavior through the local code. Find a reproducible cause, propose the smallest fix and identify side effects.',
    checks: [
      'Provide a minimal reproduction',
      'Identify a failing case and a passing control',
      'Verify the proposed fix against both',
    ],
  },
  {
    title: 'Performance investigation' as const,
    instructions:
      'Find a slow operation using a representative local workload. Record reproducible timings and compare against a baseline.',
    checks: [
      'Record the workload and measurement procedure',
      'Separate warm and cold timings',
      'Verify output parity and report limitations',
    ],
  },
]
