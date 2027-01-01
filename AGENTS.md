# Software Factory

- Make implicit state machines explicit. Name the states and events of a workflow, define valid transitions in one place, and represent failure, cancellation, recovery and terminal states where applicable. Derive UI flags from the current state. Guard against duplicate or stale asynchronous results. Cover normal and rejected transitions in focused tests.
- Pass this requirement to any future Factory goal threads. When UI work is ready, coordinate final evaluation and rework with the designated UI thread. Include the affected files, reproduction steps, states to exercise, and remaining concerns.
- When interacting with Cloudflare, use the cf CLI unless the project has a Wrangler configuration file.
- Use GPT-6.3-Astra with medium reasoning for current and future forked Codex goal threads, including follow-ups. Leave the UI work thread's reasoning setting unchanged.
- Fork the current Codex chat for specialized work. Keep forks in the same checkout on the current branch. Coordinate file ownership before editing shared files. Do not create separate worktrees or branches for these chats.

## Standing Factory goal

Build an open-source-quality local application for building and maintaining real software. Continue coordinated goal threads and evaluate the harness against the [seven-layer workflow](https://x.com/0xcodez/status/2137946611636490336). Carry the acceptance targets in [docs/FACTORY_FLOW.md](docs/FACTORY_FLOW.md) into relevant forks. Prioritize end-to-end proof, independent feedback and durable prevention of repeated mistakes. Keep execution local and Codex-only. Preserve explicit human control of merges and publication. Record gaps and real-run evidence separately from simulations.

## Harness engineering

Use [Lauren Tan’s hierarchy](https://x.com/poteto/status/2130046873268334977) as the design standard for the harness. Start at the lowest layer that can reliably prevent a failure. Prefer explicit types and module boundaries, static checks, executable behavioral contracts, formal checks for critical state spaces, runtime invariants and replay, then fast reproducible feedback. Reserve agent judgment for questions these cannot settle. Evaluate instructions and skills against a baseline before claiming improvement. See [Harness verification](docs/HARNESS.md). Keep the independent review, privacy and human publication boundaries above.
