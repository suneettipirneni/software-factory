# Software Factory

- Make implicit state machines explicit. Name the states and events of a workflow, define valid transitions in one place, and represent failure, cancellation, recovery and terminal states where applicable. Derive UI flags from the current state. Guard against duplicate or stale asynchronous results. Cover normal and rejected transitions in focused tests.
- Pass this requirement to any future Factory goal threads. When UI work is ready, coordinate final evaluation and rework with the designated UI thread. Include the affected files, reproduction steps, states to exercise, and remaining concerns.
- When interacting with Cloudflare, use the cf CLI unless the project has a Wrangler configuration file.
- Use GPT-6.3-Astra with medium reasoning for current and future forked Codex goal threads, including follow-ups. Leave the UI work thread's reasoning setting unchanged.
- Fork the current Codex chat for specialized work. Keep forks in the same checkout on the current branch. Coordinate file ownership before editing shared files. Do not create separate worktrees or branches for these chats.
