# Factory · local product requirements

Build a working supervisor for software projects on this computer. The browser connects only to a loopback service. Codex uses its existing local sign-in and model connection. There is no application login, hosted environment, cloud provisioning, alternate execution provider, automatic publication or remote write integration.

## Sources and product choices

- [0xcodez’s factory principles](https://x.com/0xcodez/status/2138366337223414102) inform [comparison goals](docs/PRODUCTION.md). Ask the operator for decisions, test enforceable rules with deliberate defects, evaluate competing patches independently, check the exact proposed commit and measure one change to project guidance at a time. Keep the final merge and publication under human control.

- [Devin advanced capabilities](https://docs.devin.ai/work-with-devin/advanced-capabilities) informs parallel work, follow-ups, stopping, skills, recurring work and outcomes. Adapt to a shared local directory by allowing concurrent reads and serializing writes.
- [Agently workforce](https://agently.dev/docs/meet-your-workforce) informs specialist roles, project memory, approvals, routines and reusable work. Keep multiple inspectable sessions with one place to find work across projects.
- [Shewbox](https://x.com/anthonyshew/status/2132559561878118532) primarily informs tangible 3D spaces, moving workers and alternative environments. Adopt its [focus card](https://x.com/anthonyshew/status/2132559565267062992), [friction capture](https://x.com/anthonyshew/status/2132559574649712964) and [report intake](https://x.com/anthonyshew/status/2132559577170473460). Retain full transcripts and use Codex for all roles.
- [Codex app server](https://developers.openai.com/codex/app-server/) provides streaming events. Use AI SDK, AI Elements and Streamdown for live and completed content. Keep the complete branded shadcn library.

The [interaction and acceptance catalogue](docs/FEATURES.md) expands the release gates into 332 scenarios with controls, expected state transitions, failure paths and upstream references.

## Acceptance checklist

- [x] R1. Replace the polling-only bridge with incremental Codex text, command, patch and completion events. Preserve permissions, reconnect, cancellation and thread follow-ups. Show failures distinctly. Keep imports read-only.
- [x] R2. Replace the table-first layout with a dark working floor, compact navigation, project scope, session list, focus card and a docked inspector. Keep the scene visible while working. Support mobile, keyboard navigation, search and reduced motion.
- [x] R3. Build an original interactive Three.js diorama with specialized stations, workers moving to actual tasks, station drill-down, four distinct environments, zoom, camera reset, pause, labels and expansion.
- [x] R4. Supervise multiple sessions. Inspect live transcript, tool output, changes and review. Provide an activity feed, work map, searchable list and board, pinning, filters, export, and a project history.
- [x] R5. Surface a single pending decision with cycling, snoozing, acceptance checks, evidence, changes requested, approval and reopening. Distinguish real work, simulated work and imported logs.
- [x] R6. Author or import Markdown reports, preview them, turn sections into editable work packages and queue selected tasks. Support controlled parallel read-only launches and individual launches with explicit workspace-write opt-in.
- [x] R7. Capture friction from runs, triage it, create follow-up work and save reusable knowledge. Manage Codex profiles, playbooks, project references, recurring schedules and project outcomes locally.
- [x] R8. Exercise real Codex end to end in the UI. Verify incremental text, worker movement, checks and final state. Record evidence and test the production build, unit and browser paths including narrow screens. Document operational boundaries and remaining limitations.

## Goal loop

Implement each group, test it against these criteria, correct failures and record evidence before checking it off. Repeat the live test after transport and UI changes.

### Additional local-only requirements

- [x] R9. Use a persistent local SQLite backend for sessions, job replay, library data and scheduled queues. Recover cleanly from interrupted jobs and keep imports in memory. Test persistence across restarts.
- [x] R10. Provide an Electron desktop entry and build. Keep Node out of the renderer, confine the service to loopback, verify app startup, and retain local browser operation. No cloud backend.
- [x] R11. Use pnpm throughout and React Three Fiber for the 3D view.

- [x] R12. Give specialists a project-scoped room, bounded live exchanges and handoff attribution. Keep completed intermediate work accessible through History.
- [x] R13. Run multi-cycle delivery goals with independent verification, retained command evidence, explicit human controls, safe restart and local approval.
- [x] R14. Read native GitHub data with the operator's existing CLI account, inspect patches and prepare a task without mutating remote state.
- [x] R15. Link report deliveries, enforce approvals across the dependency graph and recover a failed prerequisite without losing the attempt.
- [x] R16. Preserve project knowledge revisions, compare any two versions and restore without rewriting history.
- [x] R17. Keep review threads on the originating patch, preserve replies across edits and block approval on unresolved work.
- [x] R18. Inspect local Git state without mutation, assign specialists and compare sessions across the workspace.

- [x] R19. Provide compact, resizable workspaces with live worker close-ups, phase navigation and scoped transcripts.
- [x] R20. Save named Codex profiles and executable team pipelines with per-step instructions and model settings.
- [x] R21. Preserve the source transcript when asking a read-only side question.
- [x] R22. Allow operator-directed local browser checks with revocable access and visible actions.

- [x] R23. Separate checkouts, pin each tab to its service root and reject stale selections.
- [x] R24. Route delegated work, guidance and evidence back into the originating Team discussion.
- [x] R25. Accept agent-reported friction, assign a fix and preserve its provenance through resolution.
- [x] R26. Review cumulative delivery changes, verify current evidence and export only the revisions reviewed.
- [x] R27. Prepare investigation and handoff briefs from GitHub or completed local work without publishing.
- [x] R28. Scope knowledge, schedules and pipelines. Make sharing deliberate and recover from interrupted runs.
- [x] R29. Exercise the desktop developer journey with real turns, independent tests and local evidence.
- [x] R30. Detect competing edits before overwriting a collection or launching from a stale task list. Recover independent changes and preserve a private copy for manual conflicts.
- [x] R31. Browse and queue work without a working CLI. Recheck availability in place without starting a turn.
- [x] R32. Turn source search results into a scoped Team draft and recover a handoff without silently authorizing a new agent.
- [x] R33. Count verified Tester assignments in the current cycle. Exclude declined edits and incomplete tools from successful delivery evidence.
- [x] R34. Recover an accepted launch if the window disappears before it receives the job ID.
- [x] R35. Persist unsent Team messages per project, channel and thread, including source references.
- [x] R36. Link exact GitHub work items to existing sessions and check for duplicate work before drafting.
- [x] R37. Reject an explicitly configured database that belongs to another checkout. Distinguish Git directory replacement from an ordinary branch change.
- [x] R38. Keep idle session lists asleep, bound per-event persistence work and cancel stale scene preparation.

- [x] R39. Keep actionable work in the Team inbox after messages are read. Group a pipeline by its current assignment and open the right thread.
- [x] R40. Inspect failure metadata at a specific GitHub Actions attempt and prepare an editable investigation with selected jobs. Reject superseded results.
- [x] R41. Record trigger, identity and timing per automation run. Support skip and restore without changing the next occurrence or spending a model turn.
- [x] R42. Preview new text files deliberately. Verify each selected patch before local export, including independent edits across Git scopes.
- [x] R43. Send a text correction to a running interactive Codex job. Confirm it only on a matching turn receipt and preserve unsent drafts.
- [x] R44. Pause a repeated failing verification before the next budgeted cycle. Keep the evidence and accept a deliberate operator recovery.
- [x] R45. Preview checkout risk on demand before switching, without updating Git state or exposing paths in the report.
- [x] R46. Follow Team threads across restarts and return to the first unread reply in the correct checkout and project.
- [x] R47. Stage a reviewed selection in a fresh worktree, verify the complete staged result and preserve both checkouts on failure.
- [x] R48. Navigate a GitHub patch file by file and prepare an editable review on an explicitly selected, reverified revision.
- [x] R49. Trace a local file to a specific first-parent change and attach that commit to a session brief.
- [x] R50. Find work by command output, source path, dialogue or review evidence in the current project and open the corresponding session tab.
- [x] R51. Record agent-authored findings and blockers in the originating transcript and Team thread during work, including after reconnect.
- [x] R52. Relay attributable notes between specialists with bounded context and independent verification.
- [x] R53. Send an explicit correction to an active session in Team and reconcile the receipt across composers without losing a newer draft.
- [x] R54. Create a verified local backup during an active turn and recover into an independent database with the same checkout identity.
- [x] R55. Preserve operator edits, admitted jobs and goal checkpoints through failed saves and uncertain commit responses.
- [x] R56. Reject stale windows after recovery and open restored work as a new draft without continuing a newer Codex thread.
- [x] R57. Retain review progress per exact revision and navigate between patch threads and their original code.
- [x] R58. Preserve unsent review replies locally and keep them out of instructions until posted.
- [x] R59. Verify job ownership, evidence and prerequisite journals before accepting delivery decisions or dispatching dependent work.
- [x] R60. Save selected Team messages as attributed project knowledge without copying drafts or unrelated conversations.
- [x] R61. Rank current references locally, preview the selection and retain the exact submitted text across edits and reloads.
- [x] R62. Require explicit decisions about revised references, validate them during admission and preserve the original launch evidence on retries.
- [x] R63. Offer review before every Builder turn, including repeated slots and later cycles. Persist the proposal before dispatch. Require fresh consent after a revision or an interrupted reservation.
- [x] R64. Route pending handoffs to Team and Goals. Show who assigned the work, the exact instructions, requested access and prior decisions. Keep unread state independent of the decision.
- [x] R65. Bind write approvals to the selected checkout and the current proposal. Recheck Git status at approval and retain the verified branch and commit with the decision.
- [x] R66. Bind browser handoffs to the current period of operator control. Preserve rejected input across polling outages, show recent actions by actor and allow explicit reattachment to the same preview.
- [x] R67. Keep the factory floor independent of chat and other views at startup. Measure the cold production load and keep navigation usable when a view fails to load.
- [x] R68. Start a delivery from selected saved Team messages. Bind the exact thread, project and chosen text at launch. Keep this context available to every role and preserve the original messages for inspection.
- [x] R69. Make new goal starts idempotent across ambiguous responses and restarts. Compare the original normalized request before returning a prior result and require explicit recovery when dispatch was never confirmed.
- [x] R70. Report the active assignment, handoff history, Builder approval and final delivery in one evolving reply in the original Team discussion. Keep agent and source threads mutually navigable.
- [x] R71. Save incomplete checkout-local drafts and reopen them after a restart. Require a fresh pipeline selection if an assignment changed. Keep drafting available when Codex is offline.
- [x] R72. Start the saved revision exactly once. Retire the draft in the same SQLite transaction as goal creation. Keep the draft if the transaction fails and require explicit recovery after an ambiguous launch.
- [x] R73. Show checkout and SQLite volume capacity independently. Keep warning, critical, unknown and in-memory states distinct. Bind every reading and repair to the selected checkout.
- [x] R74. Retain rejected edits, export a private copy and retry one collection. Protect unsaved changes when a revision conflict overlaps a separate failure.
- [x] R75. Surface pending terminal events and retry persistence without restarting Codex. Warn when backup contents can omit an outcome.
- [x] R76. Open a GitHub issue or PR directly from a canonical link. Read the exact item through the local CLI and verify its identity, including the PR head. Handle closed and merged items independently of the open queues.
- [x] R77. Turn GitHub work into a project-local thread with optional quoted context. Preserve original attribution and revisions. Detect competing updates and reopen a discussion after restart without refetching remote content.
- [x] R78. Let an operator convene read-only agents on an existing saved topic. Show the context and turn budget before launch. Keep replies, handoffs, local drafts and delivery planning under the correct discussion.
- [x] R79. Compare the checked-out commit to a local or cached remote base using the unique merge base. Keep unstaged and staged changes out of patch contents and Git attribute selection. Expose commit subjects, divergence, changed paths, binary limitations, review progress and scope.
- [x] R80. Carry an exact committed range and selected paths into Team or an editable Reviewer draft. Recheck before handoff. Preserve the original thread and reject moved references and incomplete selections when reopening.

- [x] R81. Prepare an isolated fix from a committed Team review. Revalidate the saved post, exact selected replies, both refs, merge base and paths. Start a separate worktree at the reviewed head, preserving source edits.
- [x] R82. Save a checkout-local draft without dispatching Codex. Persist a receipt and recover partial saves using the original brief and target identity. Require a current team and individual approval for write-capable Builder turns.
- [x] R83. Show current tracked Git changes for completed repairs, including shell edits. Distinguish the current snapshot from recorded session events, identify omissions and refuse a changed checkout.
- [x] R84. Select new repair files explicitly. Bind comments and review marks to the exact patch. Block approval until reported exclusions are acknowledged and reject stale revisions against the live worktree.
- [x] R85. Compare a saved local approval against the same selection on demand. Distinguish changed contents, a different selection and unavailable files. Preserve the original receipt.
- [x] R86. Track an isolated repair in its source Team thread without launching the target runtime. Require exact receipt, project, branch, commit and checkout identity. Show only activity and review metadata.
- [x] R87. Return from a linked goal to its exact Team thread and reopen the same goal in the other direction. Recover after temporary journal errors. Keep unrelated edits, discussions and jobs isolated.
- [x] R88. Triage isolated fixes across the connected project's Team threads. Surface pending handoffs, review, recovery, drafts and recorded decisions. Keep project selection and pagination explicit and reject stale or mixed results.
- [x] R89. Open the precise source discussion or validated worktree from project fixes. Preserve drafts and prevent canceled switches from activating a target after a delayed local save.
- [x] R90. Download the exact approved repair from its delivery record after replaying the saved Reviewer decision, checking current files and validating the combined patch against the pinned commit in isolation.
- [x] R91. Stage that same selection in a new local worktree. Preserve any intervening edits and distinguish a verified index from incomplete staging. Require a fresh destination identity check before opening.
- [x] R92. Retain staging attempts through restart and uncertain writes. Link only confirmed checkout identities. Show historical results independently of the current approval or index.
- [x] R93. Check a delivery without activating the destination journal. Revalidate the linked worktree before navigation. Reject stale, switched or locked targets and handle cancellation before activation.
- [x] R94. Show delivery outcomes for the approved revision in Team and Project fixes. Keep polling limited to counts and make the scope and overflow of the newest 50 attempts clear.
- [x] R95. Verify a delivery from its original discussion and open the staged diff directly. Recheck approval and destination, refuse stale links and preserve the project filter on dismissal.
- [x] R96. Open a GitHub Actions run outside the recent list. Verify exact repository, run ID and requested attempt. Surface the failed steps first and distinguish a fully loaded passing attempt from partial or unavailable evidence.
- [x] R97. Share a verified subset of CI failures in a local Team discussion. Preserve original attribution and allow a separate, explicit read of the latest attempt. Keep unrelated jobs and raw logs out of the discussion.
- [x] R98. Coordinate overlapping CI investigations. Link local queue entries, Codex sessions and Team turns to specific jobs. Distinguish older attempts and changed commits. Let the operator review existing sessions, exclude overlapping jobs or explicitly draft another investigation.
- [x] R99. Revalidate the saved GitHub Actions selection before dispatch. Bind the selected evidence to the operator prompt, retain it across service restarts, and keep stale jobs out of immediate, queued and batch launches.
- [x] R100. Carry a Team delegation through queue, launch, restart and follow-up. Preserve the original channel, author, message identity and excerpt separately from editable instructions.
- [x] R101. Address individual running sessions in a shared thread. Bind retries to their original job. Never redirect draft instructions to a replacement worker.
- [x] R102. Carry failed test commands and missing acceptance evidence into the next bounded cycle. A passing verdict alone cannot clear either.
- [x] R103. Turn saved operator feedback and open code discussions into a revision with the same project, pipeline, permissions and remaining budget. Preserve earlier review records and require evidence for the new request.
- [x] R104. Let an operator require a check from an active Team thread, follow it through retries and inspect the matching Reviewer evidence. Keep optional guidance distinct.
- [x] R105. Hold delivery when an agent ends a completed assignment with an operator question. Bind the answer to the exact Team note, retry the same role and preserve write approval gates.
- [x] R106. Preserve operator decisions across delivery cycles and show the exact briefs containing each decision in Team and Goals.
- [x] R107. Keep existing local production tabs navigable during a renderer rebuild, including previously unopened pages and unsent Team drafts.
- [x] R108. Keep session controls interactive while software WebGL draws the factory.
- [x] R109. Preserve failure evidence through a retry and show the responsible Tester and confirmed rerun in Team.
- [x] R110. Resume a repeated failure from the owning Team thread with explicit guidance and a durable receipt.
- [x] R111. Trace acceptance failures from a Team delivery through recorded agent briefs to the next verdict.
- [x] R112. Attribute a human intervention to the exact receiving brief in Team and the session transcript.
- [x] R113. Require a named passing result for each recognized failed test and expose incomplete reruns in the desktop workspace.
- [x] R114. Keep template labels readable and goal status visible in the resizable desktop sidebar.
- [x] R115. Let an operator continue a failed final review with one guided cycle on the same goal.
- [x] R116. Check GitHub main on demand and build a pinned desktop update independently of the active project.
- [x] R117. Guide proactive investigation and verification within existing permissions and surface actionable decisions in Team.
- [x] R118. Attach an isolated local browser to a new or resumed session for one turn with point and region comments.
- [x] R119. Let operators and authorized agents inspect browser failures while keeping raw console and network payloads out of diagnostics.
- [x] R120. Carry selected local browser observations into an editable, project-scoped Team draft and support an explicit two-agent investigation.
- [x] R121. Curate exact passages from multiple Team messages and explicitly promote them into editable goal fields.

See [release evidence and limits](docs/VERIFICATION.md) for the scope of testing.

## Product specification and source traceability

The acceptance checklist above is the release gate. The following flows define what each item means for a person operating a local software factory. These are product requirements adapted from public references. Names, limits, storage and safety choices are specific to this implementation.

### Operating model

The operator owns priorities, explicit starts and delivery decisions. A project is a local label within one open workspace. A workspace is an actual checkout selected from the local picker, Electron folder dialog or service startup path. A project never grants filesystem access. An agent is a named set of instructions and reasoning effort for a Codex turn. A playbook is a reusable procedure. Knowledge is reference material chosen for a task. A report describes a larger outcome. Its work packages become independently reviewable tasks.

A task owns its transcript across follow-ups. A run is one Codex turn with a job ID, access setting and terminal outcome. Stage and outcome are independent. Review means attention may be required, including when a run failed. Completed execution is distinct from approval. Distinguish sample data, local simulations, file imports and real Codex in every detail view. No synthetic test output or decorative activity may enter a real run's history.

### F01 · Start a workspace and find work · R2, R9, R10

[Agently Work](https://agently.dev/docs/work) combines work from several entry points. [Devin Local](https://docs.devin.ai/desktop/devin-local/modes) ties execution to user-selected permissions.

1. Open the packaged desktop app, choose a directory and wait for its local service. In development pass a path to the browser service or set FACTORY_WORKSPACE for Electron.
2. Restore the directory's tasks, library, schedules, reports and feedback before showing the floor. Keep local projects distinct from physical workspaces. Show the active directory and CLI version in Settings and the directory in the launch form.
3. Open All projects, filter to a project, or add a local project. Search by title, task ID, project, transcript text or a page name with Cmd/Ctrl K. Choosing a result reveals the requested page or session.
4. If the database cannot load, surface the failure and avoid overwriting user data with seeds. A missing CLI must explain how to recover while keeping local work available. Switching folders warns about running work. Closing an inspector must leave a run alive.

**Check** — launch, add a project, change scope, reload and reopen the same workspace. A second directory must have an independent store. The app has no signup, OAuth, tenant or cloud-environment setup.

### F02 · Design and launch a session · R1, R4, R7

[Devin customizations](https://docs.devin.ai/desktop/devin-local/customizations), [Agently Skills](https://agently.dev/docs/skills) and [Agently Brain](https://agently.dev/docs/brain) distinguish reusable procedures from reference knowledge. [Devin modes](https://docs.devin.ai/desktop/devin-local/modes) motivates a read-only planning path.

1. Choose New session from any workspace page, a profile, knowledge item, playbook or queued task. Explicitly choose Codex, simulation or a transcript. Start on Codex when connected. Never silently substitute a simulation after an execution failure.
2. Give the session a short outcome title, add instructions, choose an agent and optionally select a playbook. A playbook can preselect an agent. Allow overriding it. Select knowledge by name. A read-only Reviewer can inspect a change without granting write access.
3. Preview the actual assembled instructions with the task title, role, procedure, selected context and closing expectations. Show effort, access and the actual directory. Only explicitly selected context goes into the prompt.
4. Default to read-only. Switching to workspace write warns that edits take effect before review. Start once, reject empty or oversized input, keep the draft on errors and expose workspace-busy feedback. Session IDs must be stable across reloads.
5. On success open the live dock, preserve navigation and show the worker. Duplicate as draft copies editable task instructions. Retry disconnected runs via a new draft.

**Check** — create a specialist, select a procedure, attach one reference, inspect the prompt, run read-only and confirm the transcript shows the submitted text. A conflicting write cannot start.

### F03 · Observe, intervene and resume · R1, R3, R4, R8

[Codex app-server](https://developers.openai.com/codex/app-server/) defines message deltas and item lifecycles. [Streamdown animation](https://streamdown.ai/docs/animation) and [AI Elements](https://elements.ai-sdk.dev/docs/usage) inform the renderer. [Cursor review](https://cursor.com/docs/agent/review) informs inspecting changes while work proceeds.

1. Start one turn over the local service. Render incoming text progressively, with native word animation unless reduced motion is enabled. Do not animate completed history again. Do not expose reasoning or private protocol payloads.
2. Keep a tool in its original location as it changes from running to success or failure. Expand it to see command and output. Show file changes as file-level changes or patches as supplied. Do not fabricate line counts. Keep changes and review accessible during execution.
3. Follow the latest text until the user scrolls up. Preserve reading position across new data. Provide a return-to-latest control, older messages, search, copy, plain-text export and a text attachment for follow-ups.
4. Stop interrupts the active job. Closing the panel does not. A successful turn enables follow-ups on its thread. A follow-up invalidates prior approval evidence and checks. Failed, stopped or interrupted work remains distinguishable from a successful result.
5. Recover a lost HTTP stream from its event offset. A renderer reload can replay the saved prefix plus job events. An app restart must identify unfinished work, not claim it finished. An invalid or foreign thread ID cannot be resumed.

**Check** — measure a genuine Codex run through the browser, record message lengths before completion, actual commands, terminal outcome, animation presence and worker position. Exercise stop and resume with deterministic protocol tests.

### F04 · Navigate a living floor · R2, R3, R11

[Shewbox floor](https://x.com/anthonyshew/status/2132559561878118532) and [worker movement](https://x.com/anthonyshew/status/2132559567267721382) inform an original React Three Fiber environment. Keep the larger Devin-style session workflow available throughout.

| Signal | Location | Operator action |
| --- | --- | --- |
| Draft accepted into backlog | Queue | Select a queued task and inspect its launch settings |
| Started, no substantive command yet | Lead | Inspect the turn and its requested outcome |
| Active implementation tool or patch | Workers | Inspect command output and file changes |
| Test command observed | Checks | Inspect the verification step and evidence |
| Turn ended or delivery returned | Review | Examine the result and record a decision |
| Friction reported | Feedback station | Capture, triage, reuse or resolve |

1. Show scoped counts and a clear indication of demo vs live activity. Use real task stages to drive worker destinations and highlight the selected task. Background decoration is independent of task counts.
2. Choose a station. A single match opens directly, multiple matches narrow the session list, and empty states allow clearing a filter. Clicking a worker reveals its task. Do not reset the selected session on camera changes.
3. Switch Factory, Kitchen, Studio or Office. Preserve state and semantics across each theme. Orbit, zoom, recenter, hide labels, pause motion and expand. Escape exits expansion. A motion pause affects visualization only.
4. Keep keyboard-accessible alternatives, a compact layout on narrow displays and an operable work list even without WebGL. The drawer must not blur or cover the desktop scene.

**Check** — with a real job selected, compare worker positions and counts before and after a test tool starts and after completion. Test a skin switch and camera reset.

### F05 · Triage and deliver · R4, R5

[Agently Approvals](https://agently.dev/docs/approvals), [Linear triage](https://linear.app/docs/triage), [Shewbox focus](https://x.com/anthonyshew/status/2132559565267062992) and [Blume deliveries](https://blume.codes/docs/deliveries) connect an outcome to its evidence and decision.

1. In Needs you, show one pending review with count, project and ID. Cycle without changing the task. Snooze to remove it temporarily, with a path back through Needs review. A snooze never archives or approves work.
2. Review changes opens the file list. Expand a patch or inspect a command in Transcript. In Review add acceptance checks, check them off and attach evidence manually or from tool output.
3. Approval needs at least one completed check, no incomplete checks, and nonblank evidence. Record the decision and move to History. Archiving without approval is a distinct action. Reopen returns it to review.
4. For changes requested, require notes. Reuse notes as a follow-up draft and submit explicitly. Check the next turn separately. No approval button pushes, merges or sends external communication.

**Check** — test both branches, including disabled approval, archive vs approve, and persistence after reopening.

### F06 · Manage parallel work · R4, R6

[Devin advanced capabilities](https://docs.devin.ai/work-with-devin/advanced-capabilities) informs supervised parallel sessions and [Agently Work](https://agently.dev/docs/work) informs cross-project triage.

1. Inspect active or historical tasks as a table or board. Filter by stage, source or pin, sort by title, recency or duration, and pin important work. Open from either representation without losing the task ID.
2. Use Activity for recorded events across the scope and the project map to locate work by project and stage. Select an item to inspect the underlying session. Use Insights for project totals, outcomes, tool and edit counts.
3. Launch independent reads together from a reviewed queue. Limit concurrent execution to four local read-only jobs. One workspace write requires exclusive access. Keep rejected work queued. A running job remains visible after navigating to another.
4. Track recurring work separately from explicit launches. There is no delegated provider, autonomous escalation to write or claim of VM isolation.

**Check** — queue multiple tasks, inspect before dispatch, verify two independent read-only runs and reject a conflicting write. Verify project scope, pins, board, search and history.

### F07 · Report to work packages · R6

[Shewbox report intake](https://x.com/anthonyshew/status/2132559577170473460) and [Devin orchestration](https://docs.devin.ai/work-with-devin/advanced-capabilities) inform decomposing projects into manageable units.

1. Create a report, paste a design or import a local Markdown file, identify the destination project and inspect rendered Markdown. Save the source independently of the tasks it creates.
2. Convert headings to proposed tasks with their own instructions. For unstructured input use the title and full body as one proposal. Let the operator edit, deselect and review the package list before creating work. Show the destination and number selected.
3. Queue accepted packages. Keep an association to the report. Queuing consumes no model credits. Launch individually to change role or permissions, or explicitly launch several read-only packages. Report partial failure without dropping unstarted work.

**Check** — use a two-section report, edit a task, queue the selection, inspect the queue and return to the saved report.

### F08 · Learn from the last run · R7

[Shewbox complaints](https://x.com/anthonyshew/status/2132559574649712964), [Devin session analysis](https://docs.devin.ai/work-with-devin/advanced-capabilities) and [Agently Brain](https://agently.dev/docs/brain) inform a deliberate feedback loop.

1. Record a blocker from the feedback station or a specific session. Preserve its project and source. Keep the original run accessible.
2. Resolve or reopen it. Alternatively turn it into queued work or save a reference with the corrective guidance. A saved lesson must be selectable in a future prompt and visible in the preview.
3. Save an effective task as a playbook. Edit its procedure and default profile. Search instructions, update profiles and effort, prevent deletion of referenced profiles or playbooks, and preserve references across renames.
4. Knowledge and feedback remain local until explicitly included in a Codex prompt. They never grant additional permissions.

**Check** — capture friction, create a project reference from it, reuse it in a draft and verify the selected reference survives reload.

### F09 · Routines · R7, R9

[Agently Routines](https://agently.dev/docs/routines) and [Devin scheduling](https://docs.devin.ai/work-with-devin/advanced-capabilities) inform reusable recurring work.

1. Select a playbook and project, choose hourly, daily or weekly, enable the schedule and show the next run. Run now prepares a draft. Disable prevents future scheduling.
2. The local service checks due work independently of the renderer. Insert one queued task per due occurrence, then advance the next run. After downtime coalesce missed occurrences into one catch-up. No automatic model spend.
3. Prevent deletion of a required playbook. Show the queued item in its project. Changes to schedules and library entries must persist.

**Check** — advance the service clock over a due time twice, restart and verify exactly one queued item for that occurrence.

### F10 · Boundaries and quality · R8–R11

Use the pnpm lockfile, production build and packaged Electron shell. Keep the renderer sandboxed and isolate Node capabilities. Local APIs check host, origin and request type. A chosen directory is server-owned. Persist events and recovery state per directory. Imported file handles and raw imported transcripts remain transient. The desktop and browser builds use the same service code. Distinguish tests using fixtures from real Codex execution. Verify a narrow viewport, accessible names, reduced motion, loading and empty states, restart and failure behavior.

### F11 · Operate a compact live workspace · R1, R2, R3, R4

Use a resizable dock with keyboard and pointer controls. Animate expansion, docking and disclosures. Keep the selected transcript, tab and draft stable while changing widths. Show the command, elapsed time and latest output during work. Surface quiet periods and command failures. Label simulations. Use Pierre Trees and Diffs to navigate files, inspect individual edits, switch between raw, unified and split comparisons and wrap lines. Use JetBrains Mono for code. Exercise W06, C04–C10 and D02–D04 in the [catalogue](docs/FEATURES.md).

### F12 · Run a bounded team discussion · R1, R4, R7, R9

[Slack threads](https://slack.com/help/articles/115000769927-Use-threads-to-organize-discussions) inform the conversation layout and [Agently specialists](https://agently.dev/docs/meet-your-workforce) inform handoffs. Keep ordinary posts local. An explicitly started discussion sends a topic and recent in-thread replies to the chosen profiles in sequence through read-only Codex turns. Show the actual speaker, source session and stop control. Allow the operator to steer the next turn. Stop on cancellation, failure, empty response or the turn limit. Persist the posts without restarting the relay on reload. Exercise T01–T06.

### F13 · Inspect procedures and diagnose outcomes · R4, R5, R7

Inspect links from a profile to its playbooks and schedules. Preview a concrete prompt before opening a draft. Duplicate a procedure independently. Filter project metrics by source and outcome, compare profiles, choose a stage and open the responsible session. Export only the filtered metadata. Exercise P04–P08 and I01–I05.

### F14 · Supervise a revision cycle · R5, R9, R12, R13

[Devin advanced capabilities](https://docs.devin.ai/work-with-devin/advanced-capabilities) and [Agently specialists](https://agently.dev/docs/meet-your-workforce) inform this separation of work and review.

1. Choose Goals → New goal. Review the local directory and provide a result, instructions, one to twelve acceptance criteria and a budget of one to five cycles. Display the expected turn count. Restrict workspace writes to an explicit Builder opt-in.
2. Run a Lead once. Each cycle creates separate Builder, Tester and Reviewer threads. Include earlier findings, bounded output excerpts, changed paths, failures and the latest operator guidance. Treat agent reports as untrusted context. Show the sending role, previous session link and cycle in the history. Expose source transcripts through Team and Goals.
3. Require at least one Tester command and no recorded command failures in the current Tester and Reviewer turns. Require a final standalone pass verdict. Otherwise return findings to Builder until the cycle limit. Display exhaustion separately from failure and from a human decision.
4. Pause after the current turn, then submit guidance before resuming. Stop interrupts immediately. When a process crashes, keep existing events and block further work until manually resumed. Prevent concurrent automatic launches against the same database.
5. Route the final delivery to human review. Keep earlier completed exchanges in History. Display the operator decision on the goal and retain the source transcript after approval.

**Check** — exercise a two-cycle revision, a one-cycle exhaustion, a restart, a pause with steering and approval of the final result. Verify the role-specific sandbox for each job.

### F15 · Triage GitHub work · R4, R6, R14

Use the [GitHub CLI](https://cli.github.com/manual/) with the existing local account. Discover a repository from the workspace or accept an explicit owner and name. Separate issues, pull requests and Actions. Identify unavailable resources, preserve issue and PR numbers and expose the source link. Inspect a selected PR patch. Draft a local Codex task from the selected work, review the prompt and verify the actual execution folder before launching. Opening a remote repository must never clone it, check out a branch, post, push, merge or start Codex.

**Check** — read a public repository, inspect real PR data, open a draft and dismiss it. Confirm the original working directory remains selected.

### F16 · Deliver a sequence of work · R6, R9, R15

Start from a multi-section report. Link the second task to the first and the third to both. Preview the graph before queueing. Reject references to missing packages, cycles and links outside the report or project. Let the operator change dependencies while the task is queued. Keep its ID when launching.

**Check** — open the prerequisite from a blocked row, attach evidence, finish the acceptance list and approve. Inspect the summary passed forward. Reopen an ancestor and confirm its descendants return to waiting. Replace a failed attempt, refresh, and verify that pending work follows the replacement. Only an explicit launch starts a turn.

### F17 · Evolve a reference · R7, R16

Save edits to the name or content. Compare two revisions, reverse the comparison, then restore a prior value as a new revision. Handle legacy references, unchanged edits and name conflicts. Duplicating a reference starts an independent history.

**Check** — reload after restoring. Verify the original and intervening revisions, restoration provenance and the content included in a new prompt. Previously submitted prompts retain their original text.

### F18 · Resolve a conversation in context · R5, R17

Leave a file or line comment. Reply in context, request changes and review the follow-up draft. Keep the original anchor after a new diff for the file, mark displaced threads outdated and include unresolved replies in the next draft. Allow individual resolution and reopening.

**Check** — confirm unresolved threads prevent approval even when checks pass. Verify replies remain readable after resolution and reload. Historical records stay read-only.

### F19 · Inspect, assign and compare · R4, R18

Inspect the branch and filter local changes by path. Select a subset for a review draft, respecting index and working-copy scope. Handle non-repositories, conflicts, stale selections and binary files. Use Agent desk to assign a role or open existing work. Filter sessions by activity or review gaps and compare two matching runs.

**Check** — inspect both sides of a staged and unstaged file. Confirm unselected paths are absent from the draft. Compare results, tool steps and files, then jump into the corresponding inspector. Opening a draft or comparison must leave the checkout and Codex account untouched.

### F20 · Focus a worker · R19

Select a station or bot. Match the camera to a clear place in its station. Cycle sessions without opening the inspector. Follow a selected session between phases, read its transcript and collapse it. Use the arrows to visit another phase, Open to inspect, or Escape to leave. Keep empty stations navigable. Respect reduced motion.

### F21 · Configure a delivery team · R20

In Agents choose a unique name, role instructions, model and effort. In Teams select profiles by stable identity, define step instructions and order up to ten assignments. A Lead may scope once, followed by optional Builders, at least one Tester and one final Reviewer. Save, duplicate or edit a pipeline. Reassign a referenced profile before removal.

Launch via Goals and preview the roster, workspace, write access and nominal turn count. Snapshot names, models and prompts. Only Builders can receive workspace writes. Each Tester must record a successful command and have no failed checks. The final Reviewer must explicitly pass the evidence before operator approval. Return findings to the first repeating assignment on revision.

### F22 · Ask a separate question · R21

Offer Side chats only for a session in the open checkout. Ask about the last fourteen entries, follow up on that thread, stop it independently, or start another. Keep drafts separate when switching between threads. Apply the same send restrictions to Enter and the button. Keep the parent unchanged. Side chats can read the workspace during a write, so their observations may be transient.

### F23 · Inspect a local preview · R22

Open an HTTP loopback app on a separate port. Choose desktop or mobile dimensions, navigate and type. Ask Codex opens a draft. Review the task and interaction warning before starting. Display action records alongside live frames. Take control, close the preview, or end the turn to withdraw access. Never treat page text as operator instructions.

### F24 · Enter the correct checkout · R23

Use Projects & worktrees to compare folders with identical names. Show the distinguishing directories, branch, commit and outstanding jobs. Confirm a new branch from the displayed commit. If HEAD changed, paths disappeared or a branch exists, explain the failure and refresh. Flush writes before switching. Keep the original checkout active on failure. Reject requests from a stale service root before reading or mutating workspace data.

### F25 · Coordinate a handoff · R24

Start with a project channel. Read the thread and delegate with its context. Edit the prompt and permissions before running. Keep the source assignment and reporter visible. Follow the worker from the inspector. Use Team to return to the original discussion and inspect the outcome. Show unread work before recent activity. Route operator guidance only to an eligible future step.

### F26 · Close a feedback loop · R25

A live Codex turn may submit a bounded notice with evidence and a suggestion. Derive identity from the job. Reject duplicates within a turn. Open the notice in Team or Friction, prioritize, assign and queue once. Retain the source when the assignee changes. Save a resolution, optionally capture a lesson, close and reopen. Restart and check that local edits and original testimony survive.

### F27 · Deliver reviewed bytes · R26

Return a file comment for revision. Display the cumulative paths and the latest turn's verification separately. After the revision, resolve the thread, check the acceptance criteria and attach evidence. In Working tree select tracked paths from a single scope, or combine independent paths with the same base. Review each exact patch. Require a fresh Git read before download. Reject changed content, binary files and mixed bases. Verify the output on a clean matching baseline.

### F28 · Prepare a cross-session handoff · R27

Triage issues by number, assignee or label. Turn a bounded selection into an editable brief. Review PR conversations and CI before preparing follow-up work. In Reports compare deliveries, conflicts and open blockers. Export a Markdown synthesis. A change of source invalidates stale selections or drafts. Keep all remote activity read-only.

### F29 · Keep work reusable and recoverable · R28

Default new material and teams to the current project. Identify shared records explicitly. Preserve other projects' records during edits and restore history as a new version. Check stale references and duplicate candidates before launching. On a stream interruption reconnect from the last accepted event. An interrupted stored job needs an operator decision before further execution.

### F30 · Repeat the operator journey · R29

Follow the [live runbook](docs/DEVELOPER-RUN.md). Compare startup, delegation, tool traces, review, corrections, delivery, scoped data and restart to independent evidence. Keep failed attempts visible. Route defects to focused goal threads with reproduction evidence. Verify fixes against the original failure.

### F31 · Recover a second editor · R30

Open one checkout in two windows. Add different labels. Show the local and saved counts before combining them. Save different preferences and confirm that the second window offers a backup and a reversible confirmation step. Invalidate the confirmation on newly arrived changes. Refuse an outdated merge if another writer wins during review.

### F32 · Restore the runner · R31

Start with an unavailable executable. Inspect a file and prepare a task. Check the runner again after repairing the installation. Keep the draft, distinguish the service from the CLI and wait for explicit launch. Give a stuck version probe three seconds and show a short diagnostic.

### F33 · Bring evidence to Team · R32

Search the active checkout, open a result and pin the line. Append up to twelve locations to an existing engineering draft. Preserve the author's text. Remove a reference and verify its attachment disappears. Post and reopen the current source. During a separate two-turn discussion, reload while Builder works. Reconnect by job identity and wait for the operator to resume Reviewer. Keep the original handoff and check launch count after restart.

### F34 · Verify each assignment · R33

Give a pipeline two Testers. A retry replaces its own slot. A new cycle starts with zero checks. A passing summary cannot cancel a failed command, incomplete tool, declined edit or missing verification. Require an operator decision after the final successful review.

### F35 · Reconnect before acknowledgement · R34

Close the initiating browser after the runner accepts work but before the browser sees a response. Reopen the checkout. Find the original job, prompt and profile. For a resumed turn, preserve prior entries and invalidate the previous approval. For a Team handoff, restore its parent and attempt. Do not start another process to recover.

### F36 · Return to a draft · R35

Draft a channel post and a thread reply in the same channel. Reload. Open each draft separately. A successful post clears only that item. A failed save offers a retry without another post. Require confirmation to discard. If the thread disappears, keep the text recoverable without overwriting a channel draft.

### F37 · Avoid duplicate investigations · R36

Use the link in an operator prompt to identify the repository, item kind and number. Filter to the correct project. Check every selected item before a batch draft, including selections hidden by the current filter. Open the relevant transcript or explicitly prepare another draft.

### F38 · Defend checkout boundaries · R37

Use two directories with the same leaf name. Bind a private database to one and verify that the other cannot load it. Preserve a folder's history when Git is first initialized. Reject a stale window when the repository is replaced. Reopen the original repository to recover its own saved history.

### F39 · Work at scale · R38

Verify that a live tail after 20,000 archived sessions can be checked without enumerating archived fields or comparing each row to the full collection. Resume the clock when a snooze expires. Switch environments before scene preparation completes. A superseded skin cannot mark the active scene ready.

### F40 · Clear the inbox without losing a decision · R39

[Agently Work](https://agently.dev/docs/work) separates requests for attention from passive updates. In Team inbox open Needs you. Search for a session, filter by reason and open the source thread. Mark updates read. Retain work until its review, finding, discussion or dependency actually changes. A pipeline contributes its current actionable step once.

### F41 · Investigate a failed check · R40

Use [GitHub workflow run attempts](https://docs.github.com/en/rest/actions/workflow-jobs#list-jobs-for-a-workflow-run-attempt) to identify the exact job and step that failed. Show the branch, head, attempt, result and links. Disclose partial results and revalidate selected jobs before preparing a scoped investigation. A repository change, newer attempt or invalid response must prevent drafting stale context. Retry access failures without exposing raw logs.

### F42 · Account for every scheduled run · R41

[Devin scheduling](https://docs.devin.ai/work-with-devin/advanced-capabilities) and [Agently routines](https://agently.dev/docs/routines) inform recurring work. Factory queues a draft per due schedule and coalesces missed occurrences. Keep manual and scheduled origins distinct. Show due time, trigger, missed count and the actual outcome. Allow skipping and restoring an occurrence before launch. Verify queue recovery, explicit read-only dispatch, review and service restart without re-running a ticket.

### F43 · Deliver a fix with a new regression test · R42

Use [Git patch semantics](https://git-scm.com/docs/git-apply) with a tracked fix, staged documentation and a new test. Opening Working tree must not read an untracked file's contents. Require explicit preview, review and selection. Revalidate the selected versions and reject path overlap, incompatible bases, changed content and unsafe files. Replay the downloaded bytes in a clean worktree, compare all files and verify the source index did not change.

### F44 · Correct an active turn · R43

Start a direct session and wait for a turn ID. While a command is running, send a correction with [Codex turn steering](https://learn.chatgpt.com/docs/app-server#steer-an-active-turn). Bind it to the same workspace, job, thread and expected turn. Keep model, access and tools unchanged. Match acknowledgements by request ID. Reject conflicting reuses. Reconcile a lost HTTP response from the ordered journal. A rejected correction must leave the draft and the job intact. Never auto-launch a replacement.

### F45 · Interrupt an unproductive loop · R44

Compare two consecutive completed review cycles. Require matching failed commands and diagnostics for each affected Tester slot. An additional check, a new Builder file change, missing results or a different assertion prevents this classification. When another cycle is available, persist a pause with the two relevant session IDs and a diagnostic excerpt. Only the operator can release that checkpoint. Recovery after a failed save must not run another Builder by itself. Exhaust the budget normally on the final cycle.

### F46 · Check the destination first · R45

Open the checkout picker and inspect a listed checkout explicitly. Show independent status counts, a lock when present and local upstream position where known. Cancel stale displays when changing selection. Reject replaced checkouts or moved heads. Preserve the current selection, working files and index. Do not inspect nested submodule contents. A prunable checkout is unavailable.

### F47 · Catch up on followed work · R46

Follow a top-level post and restart the app. When another participant replies, keep the response unread on channel visits. Open Following from Team or Inbox, jump to the first unread response and record read state in the current workspace. Keep resolved and archived discussions quiet. Reopening work restores the same subscription. Unfollowing removes the subscription and preserves the conversation.

### F48 · Stage a reviewed delivery · R47

Mark each eligible change reviewed and select Export patch → New worktree. Enter a new branch name. Validate all revisions against the displayed commit using an isolated Git index before creating the checkout. Stage there and compare every changed path, mode and blob with a private replay. Preserve the original checkout and all operator edits. If verification fails, expose the created destination for inspection. Retrying a failed open must reuse it.

### F49 · Narrow a pull request review · R48

Open a pull request, filter its files and switch between a rendered comparison and raw patch. Remember viewed files for the same checkout and exact revision during this window session. Select one to eight files. Report omitted paths, truncated excerpts and binary changes. Re-read the patch and require the same repository, number, head, base and contents before preparing an editable draft. Changing the revision requires another selection. Leave GitHub unchanged.

### F50 · Explain a local change · R49

Select a tracked file and open History. Inspect up to 20 first-parent changes to the current path. Compare the selected change with its parent, including an initial addition. On a moved head require refreshed history. Surface unreadable comparisons without losing the current brief. Add the path and full commit ID to the objective while retaining previously selected sources. Stay local and wait for launch.

### F51 · Resume work from its contents · R50

Filter Sessions to a project, then search for a distinctive failure, path, response, check or review reply. Show the match category and enough context to identify the result in list and board views. Open the matching inspector tab. Cancel obsolete work on query or scope changes. Clearing the query restores the current filters. Keep the interface responsive during large searches.

### F52 · Share a finding while work is running · R51

Agents working on admitted sessions can leave up to four distinct updates through the local Codex tool. Bind the author and scope to the originating job. Display a single copy per surface, preserve the original timestamp and make the text searchable. Show a current blocker in Needs you. Superseded notes remain available in the thread. Allow navigation in both directions. Keep side chats out of the shared feed.

### F53 · Hand work to the next specialist · R52

Use the previous successful Team assignment on the exact topic and job. Preserve the author and category of the local note. Include relevant recent notes in goal briefings, enforce the prompt budget and treat each claim as unverified. In a busy pipeline, prefer the newest selected reply and its exact chain of earlier questions over unrelated updates. Limit the set to four notes from the last six turns across the current and previous cycles, within 3,200 characters. Only allow replies to the notes actually shown. A note cannot satisfy a test, advance a step, grant access or spend a turn. After a reload, wait for the operator to resume a paused discussion.

### F54 · Steer work from Team · R53

Open a thread with one eligible active session. Identify the recipient and distinguish local conversation from an instruction to the running turn. Hold one pending request per job across the two composers. Keep rejected or uncertain text recoverable. Retry uncertain delivery with the original request ID and original text. A confirmed instruction appears once in each view and only clears the exact originating draft. Preserve newer edits, including when the final job event arrives with the receipt.

### F55 · Back up a running project · R54

Flush pending changes before taking a consistent read of this checkout's SQLite database. Show space requirements, job counts, interruption risk and the path of the resulting copy. Verify integrity and publish the receipt together with the copy. A retry uses the same operation ID. A corrupt copy, invalid directory, substituted checkout or insufficient capacity must never overwrite existing work.

### F56 · Recover from a storage failure · R55

Reject an unsaved launch or instruction. If a live turn cannot persist an event, stop it and retain the failure for reconciliation. Inspect the journal after uncertain commits. Allow retrying a write without automatically repeating a tool or launching another agent. If a goal checkpoint fails, preserve the reserved job until its outcome is known. Never silently turn a failed stop into a resume. Warn before unloading a window with pending or rejected edits.

### F57 · Return to an earlier journal · R56

Create a separate recovery copy through Workspace details or the offline recovery command. Inspect the original checkout identity and the file digest before detaching thread references. A stale tab with matching collection revisions must still be refused when the root database changes. From a new window, find a recovered session by filter. Inspect the transcript and current checkout before opening an editable draft. The original session, its later messages and files must remain intact.

### F58 · Resume a multi-file review · R57

Mark individual revisions reviewed, select the next unread patch and compare the original change with the latest one. Filter the file tree to revisions with open threads. From Review, visit the original file and line range. An updated patch must never inherit a previously reviewed revision's status. Keep the thread readable when the underlying patch is unavailable.

### F59 · Keep unfinished replies private · R58

Begin a reply from a line marker, change tabs and reload. Restore the draft with the comment. Keep the thread open and block approval while text is pending. Post explicitly to include the reply in review feedback or discard it without altering the conversation. Sending further instructions requires a separate action.

### F60 · Record an operator decision · R59

Retain the admitted session and project on each job after launch and restart. Validate the final goal checkpoint, failed commands, evidence, acceptance checks, comments and dependencies on the local service. Keep the inspector open if saving fails. Only advance after confirmation. A late response must preserve edits in another inspector. Recheck prerequisite journals on queue launch.

### F61 · Carry a team decision into the next session · R60

[Devin Memory](https://docs.devin.ai/product-guides/memory) motivates carrying project lessons across tasks. Choose a message in Team, inspect attribution, select and edit up to six visible excerpts, name the note and save to the originating project. Keep an unsent reply private. Resolve duplicate names or a stale source before saving. No model call is needed.

### F62 · Find and inspect context · R61

[Agently’s workforce guide](https://agently.dev/docs/meet-your-workforce) motivates local search and visible provenance. Rank accessible notes using the brief, paths and symbols. Offer search, selected-only filtering and version previews. Require explicit attachment. From the transcript, open Session references to copy the submitted text or compare it with the current version using Pierre. Identify legacy prompts without trustworthy offsets.

### F63 · Recover from a changed reference · R62

Save ordered reference IDs and text ranges in the first prompt. Block batch launch on missing, stale, ambiguous or unverified references. In individual review, compare revisions and opt in again. If a different window edits a selected note, reject the launch before starting a worker. Allow refreshing notes without losing the draft. Guard local edits and other library changes. Recheck the exact selection inside the SQLite admission transaction. Keep matching transport retries idempotent and prevent a changed request or later task save from rewriting the original evidence.

### F64 · Review the plan before editing · R63

[Devin Local modes](https://docs.devin.ai/desktop/devin-local/modes) separates read-only investigation from implementation. In Factory, let the Lead finish and hold the next Builder before it receives a session. Default to review when enabling writes. Show the specific agent, model settings, cycle, previous report and full prompt. Support pipelines that start with a Builder and those with multiple Builders.

### F65 · Decide in the originating thread · R64

[Agently approvals](https://agently.dev/docs/approvals) motivates reviewing proposed actions in one queue. Open Needs you and revise the assignment, approve a single turn or confirm that the goal should end. Keep the new proposal pending after revision. Reopening the page, marking messages read or resuming the goal cannot grant permission. Show the outcome in Team and the decision history in Goals.

### F66 · Confirm the target of a write · R65

Display the working directory and local Git summary. If inspection fails, disable approval and allow retry. Recheck the current branch, commit and status records on the service. A stale approval launches nothing. Let the operator refresh and inspect the new checkout before trying again. Distinguish folders without Git from a failed Git inspection. See BH01–BH12 for the test cases and limits.

### F67 · Recover a browser handoff · R66

Open a local page, enter text and choose Ask Codex. If control changes before launch, reject the stale request. Refresh the original preview, verify the image, preserve the instructions and wait for a new submission. Follow Browser activity through the turn and check the page itself before accepting the result. Never automatically resend rejected input.

### F68 · Recover an unavailable view · R67

Open the factory floor in a new profile and measure script requests before opening a session. Block the Team module, use the rest of the app and restore the missing file. Warn about unsent drafts, flush pending writes and prevent reload if saving fails.

### F69 · Launch a pipeline from Team · R68

[Devin’s in-thread workflow](https://docs.devin.ai/enterprise/getting-started/get-started) informs the entry point. Choose Plan goal in Team. Include only relevant saved messages, choose an exact passage when the source exceeds the limit and write the objective and checks separately. Select a pipeline and verify permissions before starting. Reject stale or foreign source text. Later replies do not change the active assignment.

### F70 · Recover an interrupted launch · R69

Drop the response after the service accepts a goal. Keep the submitted draft frozen. If a refresh finds the request, reconnect to the existing goal. Otherwise allow a retry using exactly the submitted snapshot. Reject a reused request ID with different instructions, source, permissions or pipeline.

### F71 · Supervise delivery from the original discussion · R70

Follow the current agent and each handoff. Open the exact Builder proposal in the agent thread, revise it and return to the source. Confirm that the same status reply survives reload, presents the final review and respects operator approval. Keep the saved message context visible from Goals if the original discussion disappears.

### F72 · Prepare a goal across work sessions · R71

Save a partial brief from Goals with Codex unavailable. Quit and reopen Factory. Verify the original instructions, source selection, checks, pipeline, permission choices and budget. Check that no job or goal appeared. Start explicitly. If a saved team or profile has changed, require an explicit choice and reset write access. Let the operator detach a stale Team excerpt without editing the original post.

### F73 · Recover at the launch boundary · R72

Save the exact complete brief before attempting a launch. Disconnect before admission and reopen the draft. Disconnect after admission and recover the goal. In both cases use the original ID. Reject delayed writes, discarded revisions, changed permissions and mismatched projects. Starting a draft in a second window must preserve unsaved changes in the first.

### F74 · Check storage before a long run · R73

Open Workspace details on a local checkout. Inspect the free space on both volumes and the time of the reading. Open a warning from the toolbar on a narrow screen. Refresh after freeing space. A missing volume or late result must not turn an unknown value into zero, cross into another checkout or start work.

### F75 · Recover an edit across two windows · R74

Reject a preference save, then edit the project list from two windows. Show both the conflicting records and the failed collection. Keep reload actions unavailable while unrelated writes remain. Allow a private export and a scoped retry. Recompute conflicts when a newer edit arrives. Require explicit consent to discard.

### F76 · Confirm an interrupted session · R75

Reject an event insert while Codex is running. Surface the pending outcome and explain which data a backup would exclude. A failed repair remains actionable. After write access returns, refresh without writing. Retry explicitly, check the stored sequence, then reload. Only the original job may exist.

### F77 · Start with a link from a maintainer · R76

Paste a canonical link. Verify that the issue or PR number, source repository, author, state and update time match. For a PR, inspect the full head and branch direction. Load the patch or checks against that revision. Use Browse repository to return to the list. When the input changes, prevent actions against stale details.

### F78 · Discuss changes before committing work · R77

Select a project and share the item with a local channel. Include a short note and optionally quote selected lines. Show the exact selection before posting. Keep the GitHub title as plain display metadata. Revisit the latest version and record a changed head in a reply with the new timestamp. Reopening the project shows the saved conversation without a network request. A different project must not inherit the post.

### F79 · Convene the team in place · R78

Open a saved operator topic with at least one reply. Leave a draft in the composer. Preview the discussion context and select a pair or saved pipeline. Confirm the speaker budget. Follow the handoff from the first speaker to the second and verify their conclusions under the original message. Restart, verify no automatic launch and choose specific messages for a delivery goal.

### F80 · Inspect a committed feature · R79

Choose Working tree → Compare branch. Select a base with commits absent from the current branch. Inspect the two counts and compare only the files the feature changed. Check commit subjects, copy a hash, mark a file reviewed and move to the next unreviewed file. Filter down to one path. Confirm a local edit, index change and replacement Git attribute cannot substitute different bytes in the preview.

### F81 · Review with two specialists · R80

Select one file and filter it out of the navigator. Check the hidden count. Open Discuss in Team and verify the paths and commit range before posting. Request a read-only discussion, inspect both replies and follow the selection back from the thread. Move the base branch, then verify the thread reports a stale comparison. Require an explicit choice before comparing the current checkout again.

### F82 · Move selected findings to an isolated fix · R81, R82

Open a saved branch discussion with two reviewers. Choose Prepare isolated fix, enter the new branch, brief and acceptance checks and include only one reply. Create the worktree. Verify the source checkout retains its local edits, the destination starts at the reviewed commit and no job runs. Open the draft, inspect the selected snapshot and choose a team. Confirm Builder edits start disabled. Enable editing and confirm each Builder requires review.

### F83 · Recover a partial save · R82

Interrupt the final receipt update after the target draft is durable. Close and reopen the thread. Recover draft must restore the exact original selection and instructions. Finish saving and check for one destination, one draft and zero starts. A changed reply, a replaced directory or a modified draft must prevent automatic reuse.

### F84 · Verify the delivered repair · R83

Approve the exact Builder handoff. After testing and review, open the delivery. Inspect the current tracked patch, then refresh it. Confirm an edit made through a shell is visible even without a recorded file event. Check the verification evidence and record the local decision. No Git commit or publication follows.

### F85 · Include a new file and recover from a stale review · R84

Start with a tracked edit and an untracked Markdown file. Check that the list response contains no new file contents. Include the file and start a thread in Changes. Resolve it, remove the file from review and check the exclusion count. Acknowledge the exclusion and refresh. Approval must require fresh acknowledgement. Include it again, edit it outside Factory and try to approve. Keep the delivery pending until the operator refreshes and confirms the changed revision.

### F86 · Recheck a saved decision · R85

Open a delivery record with a new file. Confirm the initial read lists names only for new files. Select the approved files explicitly, compare, edit the file on disk and refresh. Verify that Factory reports a change without modifying the decision. Remove a previously included path and distinguish an unavailable comparison from a mismatch.

### F87 · Monitor an isolated repair from Team · R86

Expand the fix in its original thread. Inspect a saved draft, then start the goal in its worktree. Verify that a pending Builder shows an approval request in Team. Approval controls belong to the worktree. Check the final verification count, unresolved thread count and recorded revision after delivery. Reopen the decision and verify the old approval disappears on refresh. Close the panel during a read and reject late results.

### F88 · Navigate both ways after a restart · R87

Open a saved fix, interrupt loading the target journal and retry. Return from the goal during Builder approval. Interrupt the source read, retry, then reopen the original proposal. Check the same route after service restart. A read of a dormant target must not run scheduled tasks, start Codex, migrate storage or recover interrupted work. Distinguish interrupted checkpoints from a pending human decision.

### F89 · Triage work across discussions · R88

Open Project fixes from a page outside Team. Verify that pending Builder approvals lead the results. Search by title, branch, channel, commit and approved revision. Load the next 12, then refresh with a new receipt on the first page. If a later page fails, remove stale approvals and offer retry. Verify that a missing discussion or unavailable checkout affects only its own row.

### F90 · Follow an inbox decision · R89

Return to a draft from another channel, open its thread and verify the selected branch is expanded. Find the pending Builder from the Team inbox and open the same proposal. Repeat with a delayed source save, cancel and confirm the target received no activation request. Confirm a stale thread, switched worktree or discarded draft cannot redirect to unrelated work.

### F91 · Verify the approved selection · R90

Approve a repair with a tracked edit and an explicitly included addition. Reopen the record, preview those files and select Deliver fix. Compare the patch to the review, replay it on a clean checkout at the displayed HEAD and run the project tests. Repeat after an edit or reopened decision. The old dialog must refuse delivery. Omitted files stay excluded.

### F92 · Stage and inspect a separate local branch · R91

Enter a new branch, verify the staged files and confirm no commit was made. Check the source and repair worktrees independently. Race two requests for the same branch. Add a lock or hidden change during staging and confirm the checkout survives with an incomplete result. Lock a finished checkout before opening. Resolve the lock and retry Open without repeating delivery.

### F93 · Recover a worktree without repeating creation · R92

Drop the response after staging succeeds. Find the branch and revision in Delivery history. Restart and compare its staged files. Repeat with a failed terminal receipt write. The original attempt must remain unconfirmed even when a live check matches. Reusing the attempt ID must never create another checkout or apply a second patch.

### F94 · Inspect and open a previous delivery · R93

Change the repair after approval and confirm its independently staged destination remains verifiable. Switch the destination branch at the same commit, lock it, or replace the checkout. Open must refuse a stale destination. A later working copy edit on the original branch must report a change. Restore the files and confirm Open lands on Working tree. Dismiss a delayed Open request and verify no destination journal was activated.

### F95 · Follow an approval through staging · R94

Create a successful and an interrupted delivery. From the original discussion, verify the counts and open the list at desktop and phone widths. Check a project with more than 50 attempts and an earlier approval. Only the current revision contributes to the window. Confirm a restart can recover the summary without starting any jobs or changing the repair journal.

### F96 · Verify a branch from Project fixes · R95

Filter by revision. Open the list, check an index and close the dialog. The filter survives. Change staged bytes during the approval check and verify the result cannot claim a match. Reopen the decision and confirm Team refuses old attempts while the repair history remains intact. For a current approval, open the branch directly on its staged files.

### F97 · Inspect a specific CI failure · R96

Open a canonical GitHub Actions link. Follow an attempt link after it has been superseded. Require an explicit action to inspect the latest attempt. For a failed job, put the failing steps first and let the reader expand the rest. Distinguish absent metadata from success. Never infer a passing result from skipped jobs or a partial response.

### F98 · Coordinate CI triage · R97

Select failed jobs, choose a Team channel and confirm the local post. If selected job metadata changed, require a fresh selection. On a temporary failure keep the note and allow retry. After restart, inspect the original snapshot offline, then load the latest run. Keep discussions attached to the precise job selection and attempt. Verify that two read-only agents can discuss the failure with an explicit turn budget.

### F99 · Avoid duplicate CI work · R98

Queue an investigation for one failure and reopen the same run after restart. Select that job and a second failure. Inspect who has worked on the first, cancel without losing the selection, then prepare a draft with only the second. Recheck its metadata before opening the composer. A change to related sessions during verification invalidates the choice. Retain the job selection on a temporary error. A rerun may show the earlier sessions as history, but those sessions must never exclude jobs on the new attempt.

### F100 · Launch after the workflow changes · R99

Queue an investigation with an operator note. Restart the local service. Review the saved attempt, commit and failed steps without making a network request. Verify the live run only on explicit launch. If a rerun superseded it or the selected evidence changed, retain the queue entry and offer access to the latest run. Retry a temporary failure without retyping the note. Complete a separate session during verification. Check that only relevant changes can cancel this launch, including a changed prerequisite, a claimed session number or a closed checkout. Repeating an accepted request returns its original receipt even when GitHub is offline.

### F101 · Understand a rejected or uncertain launch · R99

Compare a rejected selection inside New session. Distinguish a newer attempt from changed jobs, steps and partial lists. Cancel comparison, retry and verify the result still belongs to this draft. A read never changes the selection or starts Codex. If an immediate start loses its response and the journal cannot confirm the outcome, show the original request ID. An explicit retry must reuse the session number, ID, prompt and access. Confirm that a successful first admission leaves exactly one session after reload.

### F102 · Recover a delegated session · R100

Delegate a reply. Opt in to one additional message and inspect the assembled prompt. Close the browser after acceptance. Reopen the session and return to the exact source reply. Verify that another window claiming a queue number cannot route unrelated work into the source thread. Treat an edited original as historical and preserve the saved excerpt.

### F103 · Coordinate two Builders · R101

Start two sessions from one Team thread. Post a local update, select a recipient by session number and send guidance. Interrupt confirmation, edit the draft, then retry. Verify that only the original worker gets the first instruction. Finish it, explicitly choose the remaining worker and confirm each receipt after reload.

### F104 · Reproduce a failed test and verify the fix · R102

Run a delivery with at least two cycles. Have a Tester reproduce a failed suite and a Reviewer record a gap. Confirm the next Builder receives both. A different suite, an unrelated Tester slot or a summary claiming success cannot clear the failure. Rerun the same suite and verify every criterion again. Repeat the failure unchanged to exercise the stall boundary. Only a deliberate resume can continue a stalled goal.

### F105 · Request a revision after a passing review · R103

In the final Reviewer session request changes, include a reply to an open code comment and leave another thread resolved. Preview the exact handoff in Goals. Edit the saved feedback in another window and verify that submitting the stale preview launches nothing. Submit the refreshed version and interrupt the response. Reopen Team and verify one receipt, one new cycle and renewed Builder approval when configured. Require a separate evidence line for this request and keep the original launch brief intact. The operator still decides whether to approve delivery.

### F106 · Add an acceptance check while agents are working · R104

Open the source thread, select the exact delivery and choose **Require check**. Verify the request reaches the next assignment, survives reload and stays in the criteria for later reviews. A Reviewer already in progress cannot satisfy a new check, even by reporting a pass for the next number. If no further cycle is possible, close the control when the final Reviewer starts. Compare this with optional **Guide next turn**. Inspect the receipt's review history and follow the Reviewer and receiving agent links separately. Suppress links when the session binding is ambiguous.

### F107 · Resolve a delivery blocker · R105

1. The last admitted Team update on a completed goal turn determines whether it needs a decision. A later finding or handoff supersedes a blocker. An open question takes precedence over a passing verdict.
2. Show the question, author, session and retry permissions in Goals and Team. Ordinary posts and Resume cannot answer it. Keep Stop available.
3. Commit the answer and receipt before dispatch. Retry the same slot in the same cycle, including a new approval for every gated Builder. Keep previous checks and suite failures. Replaying the receipt cannot start another job.
4. Refuse a mismatched thread, stale job, changed answer or closed question. After an uncertain write, reconcile against the saved checkpoint before dispatch. A saved answer without an attempted retry remains paused for explicit Resume.

### F108 · Follow an operator decision across the team · R106

1. Keep the authenticated question and answer paired in feedback order, even after newer edits fill the recent guidance window. Treat the original question as quoted agent data. Keep acceptance requirements and independent test evidence separate.
2. Verify capacity for every role before acknowledging a new decision. If a complete answer cannot fit, keep the question open and retain all prior receipts.
3. Record brief inclusion on the actual assignment reservation. Preserve previously approved prompts unchanged. Never infer inclusion from matching free text or a later agent summary.
4. Show the decision under the matching Team answer and in Goals. Group links by cycle and open the exact local transcript. Missing or conflicting sessions cannot resolve to a different transcript.

### F109 · Survive an in-place rebuild · R107

1. Open Team on the production server, enter a draft and start a new build. While the original output is unavailable, open Goals for the first time. Return to the same draft without a page reload.
2. Capture a complete UI on first use. Reject incomplete or mixed output with a retryable response while keeping the workspace API available. Never serve arbitrary workspace files or the internal manifest.
3. Keep the open service on the original build until shutdown. A new service can open the replacement build independently. A late read cannot revive a closed service.

### F110 · Work during first draw · R108

1. With software WebGL, open New session and type while the scene loads. Preserve the loading surface until the first frame can be presented.
2. Switch skins before that frame arrives. Discard stale callbacks and release the old fence. Fall back to browser presentation if synchronization fails or times out.

### F111 · Follow a failing suite through repair · R109

1. After a failed suite, run more than four diagnostics. The next Builder and the assigned Tester receive the original invocation, source session and bounded failure excerpt. A different Tester slot cannot clear the failure.
2. Open the Team delivery. Separate the reviewer’s claims from required test reruns. Show the failing assignment without copying raw reports or shell commands into the channel summary. Repeated failures pause for guidance.
3. After a verified rerun, reload Team and follow the result to the exact Commands tab. Hide the link if the session or job mapping is ambiguous. A subsequent failure reopens that suite.

### F112 · Guide a paused delivery in Team · R110

1. After two identical failures, open the blocker in Needs you. The thread identifies the paused cycle, next assignee, write authority and remaining cycle budget. An ordinary post cannot start a cycle.
2. Choose the delivery, write guidance and resume. Preserve the original review requirement. Deliver guidance once to the next assignment and show the receipt in the originating thread.
3. Race the same review in Team and Goals. Reject a stale reviewer, changed source or exhausted budget. Recover a dropped response by receipt without clearing newer edits or launching twice. A journal write with an uncertain result cannot authorize dispatch.

### F113 · Follow a requested change · R111

1. Expand Review history in a Team delivery. Show checks that failed, lacked evidence or arrived during review, retaining the original verdict when a later cycle fixes or regresses the check.
2. Record complete feedback lines in the actual issued prompt. Link Builder and Tester transcripts only for unique assignments matching the recorded brief. Preserve the original review when links are unavailable.
3. Open a receiving session to inspect the requested changes and return to the source Reviewer. Keep review evidence out of Team message text and copied discussion context.

### F114 · Identify the sender after an intervention · R112

1. Answer a blocker, resume a repeated failure with instructions or request changes after review. Record a receipt only when the dispatched brief includes that instruction.
2. Show the operator as sender on the receiving assignment with the decision or change request, original objective, cycle, check count and previous session link. Retain access to the full prompt.
3. Subsequent assignments credit their actual predecessor, even when earlier guidance remains in context. Ordinary replies, omitted instructions and ambiguous records cannot claim a new handoff.

### F115 · Verify the original failing cases · R113

1. Retain named Tester failures for the exact command and pipeline slot. Accumulate unresolved names across attempts, including after restart. Preserve the command-level gate for older records and reports without recognized names.
2. Require one clean rerun with every retained name passing. Reject skipped cases, renamed cases, partial passes across different runs and ambiguous skipped duplicates. Keep unresolved slots out of the verified count even after a successful shell exit.
3. Show the required cases in Goals with direct links to the failed and incomplete sessions. Keep names and command output out of Team summaries. Include the required names in subsequent briefs when space permits.

### F116 · Browse goals beside an open inspector · R114

1. Resize the list to its minimum width with Commands open. Display the selected goal, current status and cycle, plus compact template labels.
2. Search within the current project scope. Clear an empty result with Escape and restore keyboard focus. Filter changes preserve the selected goal.
3. Collapse and expand templates. Preview the full instructions and checks before opening the editable goal composer.

### F117 · Extend a failed delivery from Goals or Team · R115

1. At the cycle limit, offer one additional cycle for a failed final review on eligible flows below five cycles. Preview the upcoming stages and access in Goals. Retain unsent guidance when the preview closes.
2. Require explicit guidance and an action tied to the current Reviewer and budget. Keep ordinary Team replies separate. Reject stale requests and reconcile an unconfirmed submission by receipt.
3. Preserve the original launch identity, failed suites, approval gates and previous turns. Attribute the guidance to its source and require fresh verification before delivery review.

### F118 · Update the local desktop app · R116

1. Open Settings and check the public Factory repository. Show the running revision and exact target with a GitHub link. Reject malformed results and offer retry.
2. Confirm the unsigned build natively. Fetch only the Factory source, stop if main changed, and display progress while building in isolation. Browser users get an explicit fast-forward command.
3. Confirm installation separately. Save the workspace, refuse active jobs or journal repair, keep a backup, restore it on failed replacement and restart the app.

### F119 · Work through a failure and ask for a decision · R117

1. Start or resume a work session. Preserve the exact operator prompt and apply separate guidance for diagnosis or implementation. Keep side chats and discussions separate. Give delivery roles specific investigation, repair, verification and review responsibilities.
2. On a local finding or handoff, give the agent private feedback about failed tests or missing checks. Invalidate checks started before the latest edit. Repeated failures should prompt a different hypothesis. Feedback grants no new privileges or extra turns.
3. Surface active questions, approvals and guided retries in Team for the selected project. Suppress stale or ambiguous targets. Open the source conversation and require explicit action. Remove the request once resolved.

### F120 · Verify a regression discovered during implementation · R117

1. Preserve a failed qualifying Builder suite in the completed assignment. Route it to the first Tester in the frozen pipeline. Leave intentional Red failures with the configured TDD gates.
2. Keep the suite open across restarts and cycles. Require the assigned Tester to pass the original command and all recognized failing cases together. An unrelated check, a Builder self-check or a Reviewer verdict cannot clear it.
3. Show the failed assignment and incomplete rerun in the originating Team thread. Open the matching command transcripts without copying test names, command text or output into Team.

### F121 · Hand a marked page to an existing chat · R118

1. Start an ordinary session. Open a local page alongside the transcript and annotate a point or region. Hide and reopen the pane without losing the draft.
2. Reject stale attachment after input, navigation or control changes. Never retry a rejected handoff automatically.
3. Send a fresh attachment. Follow browser actions, take control or let the turn finish. Verify that the next ordinary message grants no browser access.

### F122 · Investigate a misleading success state · R119

1. Trigger a local interaction that changes a visible label but also causes a failing request. Filter Network, Console and Exceptions in Browser diagnostics.
2. In a shared chat turn, request a diagnostic read. Check the visible state and HTTP status independently. Diagnostics must never replay the action.
3. Revoke control and reject further agent reads. Replacing the preview must clear its diagnostic history.

### F123 · Triage a browser failure together · R120

1. In the connected project, select a failing request and exclude unrelated console entries. A changed, ambiguous or expired issue needs fresh selection. Changing filters clears selection.
2. Draft in #review with existing text and confirm the text survives. Draft in an empty #engineering channel and review the suggested Tester and Reviewer. Missing or ambiguous profiles leave the question unaddressed.
3. Add reproduction details and ask both agents. Verify a single thread, two read-only turns, the first answer reaching the second speaker and no browser grants. Drafting alone never starts a turn.

### F124 · Turn a discussion into a testable goal · R121

1. Pick a passage from the original message and another from a long reply. Show the selected text, original authors and combined character count. Preserve exact journal offsets through CRLF and Unicode.
2. Allow explicit addition of a selected passage to the desired result or as one success criterion. Preserve existing operator work, reject overflow and duplicates, and keep the copies editable independently of the context.
3. Save or start only after finishing selection. Inspect the gated Builder prompt for both passages and confirm the excluded text and unrelated replies are absent.

## Deliberate exclusions

No remote VMs, team accounts, provider chooser, outbound messages, GitHub push or merge, unattended writes, external integration marketplace or automatic ingestion of private documents. The operator may work on an existing local checkout. Local-only describes the app and data service. Submitting a real Codex prompt still uses the configured Codex account and its model connection.
