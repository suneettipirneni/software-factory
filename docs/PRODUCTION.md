# Deliver work with the team

## Start in chat

1. Choose a trusted local Git checkout on **Welcome** and sign in to Codex. Use any channel or DM in **Team chat**. For example, tell a teammate “We charge shipping on an empty cart. Can you fix it?” The floor also opens an editable draft for a delivery manager. Opening a view or draft does not authorize a run.
2. Answer any questions in the conversation. Check the proposed scope and confirm in plain language, such as “Yes, please!” Confirmation authorizes isolated work. A planning question, a board assignment or a **Post only** message does not grant permission to edit the checkout.
3. A manager coordinates engineering, independent review and QA. The team can resolve a tie between passing alternatives, send a failed check back for correction and rerun checks. Guide or stop ongoing work in the thread. The conversation links to the goal and the corresponding issue.
4. Review the result in Team. **Request changes** starts another checked revision. **Approve & merge** fast-forwards the local branch to the reviewed commit. This never pushes or deploys. If the worktree, commit or evidence has changed, resolve the mismatch first. A late blocker holds the merge until cleared. Changing the brief on an issue used to start a goal requires rechecking the revised scope.

New team discussions and goals default to automatic duration. The agents can finish, identify a blocker or continue while there is concrete progress. Staffed work can repeat planning, comparison, repair and verification without a preset turn count. An unresolved finding that recurs without progress stops that path. Missing proof, cancellation, transport failures or invalid decisions cannot authorize approval. A long run can spend substantial Codex quota. You can steer or stop work at any point, and previously chosen cycle limits still apply.

## Follow the work

When you confirm work on an issue, the team opens a channel such as **#iss-7**. The original conversation gets a link. You can keep typing elsewhere without losing your draft if the work starts in the background. Open the channel from Team, Board or Sessions to follow or steer the same job.

Findings and handoffs appear as messages from the people doing the work. **Show activity** includes file inspections, edits and test results. Choose a teammate to follow one person. **Search messages** includes everyone’s retained activity. Clearing the search restores your view. Scroll up to pause following, then choose **Latest message** to catch up. In an active issue channel, **Stop work** stays above the conversation.

Factory reads active updates roughly every two seconds and reconnects after a missed read. The project keeps up to 160 updates per goal, favoring findings over routine tool activity. Updates are saved at checkpoints, so an abrupt shutdown can lose the latest entries.

Find a session in **Sessions** by issue number, title, teammate or finding. Opening it cannot start another job. Completed, cancelled and superseded sessions appear in **History**. The individual Codex turns remain isolated for independent review.

A missing check goes back to the specialist in the same working copy. If a review ballot is incomplete, the reviewer can finish the decision with the recorded checks for those unchanged copies. Reported defects remain open. A stalled check or reported blocker goes to the assigned manager for read-only diagnosis and a concrete handoff. Managers cannot vote on behalf of a reviewer or approve changes. Runtime checks belong to browser QA after independent code review.

Factory checkpoints each validated Git patch as an unapproved draft. A compatible retry uses each builder’s own draft and carries forward required tests and repair findings. A changed brief, commit, assignment or project decisions can invalidate these drafts. A pause after repeated lack of progress keeps the findings in Team. Open the goal for details and an optional retry. External access blockers and customer decisions remain actionable. Retrying requires fresh proof.

## People, issues and memory

New teams start with 20 named people. Use the roster to search expertise, message someone, bring specialists onto the project or remove them from the rotation. Different people can hold the same role. The floor groups staff by function and pages through groups larger than eight. A planned assignment is distinct from a running turn.

In a channel or DM, try “Bring Maya onto this project”, “Hire another backend engineer”, “Take Maya off the team” or “Put Maya back on auto”. The composer previews the assignment. Pick a person if the role matches several people. A new hire gets a project profile, a first name and the specialty’s existing role permissions. Removing someone takes them out of this project's rotation while preserving their profile and DM history. Wait for an active project run to finish before changing its staffing.

Say “Train Maya on React and SQLite” or “Teach Maya SQLite: verify a restart with a real file”. Append “globally” to share the lesson across checkouts for the same profile ID. To undo the local change, say “Remove SQLite from Maya’s skills”. A matching project skill takes priority over a global one. Removing the project override reveals the global skill again. Lessons influence expertise matching and future assignments. They do not retrain a model, change roles or grant access.

Under **Project team**, find a person and expand **Add skill**. Choose a catalog entry, write instructions or import Markdown, including a standalone SKILL.md. Review the text and scope before saving. Only text is stored. No supporting files, scripts or external packages are loaded. New project Team, goal and work sessions can use `factory_skills` to list and read the current person's skills or install a catalog entry for themselves. The tool cannot overwrite a lesson, remove it or train another person. Isolated candidates receive scoped practice excerpts without the write tool.

Select a person on the floor or in the roster to follow them. Available staff take coffee breaks and play ping-pong. Managers coordinating the same active delivery and people in linked planning or implementation sessions can meet at the window table. These visits visualize work and availability. They never run an agent or post messages. Independent reviews stay separate. Pause the scene from the camera controls or enable reduced motion to start paused.

Ask any project teammate to create an epic, plan a sprint, assign and estimate stories, move an issue or flag a blocker. A specific issue code such as `ISS-3` keeps follow-ups attached to the same card. Open **Board** to edit a title or GitHub-style Markdown description, preview formatting, add comments and see activity. **Discuss in Team** prepares an editable draft. Once work starts on an issue, its status follows delivery and its ownership stays with engineering. Editing planning notes on a card created automatically from chat does not redirect the work. Send instructions in the linked conversation.

Switch between **Board** and **List** to triage the same issues. Combine free text and quoted phrases with filters like `is:open label:"needs review" -type:bug`, `is:blocked`, `no:assignee`, `assignee:Jun`, `parent:ISS-4` or `milestone:Launch`. Select the visible list to change the assignee, sprint, milestone, priority or status in one revision. Changing filters or receiving another edit clears the selection. Set a due date, group sub-issues under a parent or link blocking work. An open dependency holds starting and completing the issue. Closing as a duplicate links to the original. Comment authors can edit their own comments and previous text remains visible in activity.

A DM or @mention routes a board request to that teammate. Unaddressed requests default to a manager. Project members can also use `factory_board` during new Team, goal and work sessions to read issues, log bugs, update fields, maintain sprints and leave findings. Writes use the local roster identity and current board revision. File access remains role-specific. Side chats, isolated candidate runs and blind reviews have no direct write access to the shared board. Linked issue status follows the delivery and approval gates. No external tracker is synchronized.

In Team, say “I prefer short demos” to reuse a preference across checkouts, or begin with “In this project,” to keep it local. Team memory also accepts explicitly saved ideas and workflows. Review or forget them in **Team memory**. The local history aggregates tools and workflows from landed work by stack. It supplies context for future work without transferring whole source files, granting permissions or training a model.

Ask “Show my preferences”, “Change my preference from dark panels to soft colors”, “Move my preference dense lists to this project” or “Forget that I prefer dark panels”. Team asks which entry you mean when multiple notes match. In a running transcript, use a specific preference and scope. A steering message must reach the intended turn before Factory applies the change.

Direct feedback like “This page feels too crowded” stays in the project. A general preference like “I always want inline validation” applies across projects. In Team memory, correct the wording, change its scope, or remove it. Keep private details out of messages intended for reuse.

In **Team memory → Toolkits**, save a set of packages, notes and snippets for a kind of work. Choose project scope or share it across your local projects. Factory counts known public package imports added by selected, merged JavaScript and TypeScript changes. The learned lists include frequency and project counts. Copy one to customize it. The automatic catalog stores only allowlisted identifiers and counts with local deduplication keys. Snippets require an explicit save. Relevant entries and feedback are supplied to planning and engineering as suggestions. Saving a kit never installs packages or runs code.

## Watch QA

For new staffed requests the team needs an independent product review before it can offer a change for approval. The lead identifies concrete outcomes and failure cases up front. Builders get the selected prototype’s review findings. QA compares the tested build against the brief.

When the selected change includes an interactive, self-contained root `index.html` up to 512 KiB, a tester exercises the app at 1280 × 800. A second reviewer tries to break a workflow in a fresh 390 × 844 Chromium window without seeing the first tester’s conclusions. Each has up to 18 actions. These checks use browser viewports, not physical phones. Open the updating thumbnail in Team to watch or step through the current session. When the narrow check starts, the desktop summary stays available and the replay switches to the new reviewer.

The isolated preview blocks network access, external resources, persistent storage and outside navigation. For changes without a supported interactive preview, an independent reviewer inspects the selected change and its test evidence. This does not demonstrate a live backend or a running app.

For new dependency-free Node and SQLite apps, the operator can opt into backend review by starting the local service with `FACTORY_NODE_SQLITE_QA=1` on macOS using Node 24 or later. This mode requires the standalone Node service and macOS sandbox-exec. Ask for a new full-stack Node and SQLite app from scratch. Both reviewers exercise the selected immutable `public/index.html` and `server.mjs` with separate disposable databases. The server must create SQLite at `DB_PATH`, listen at `SOCKET_PATH`, serve the exact document at `/`, and use relative JSON endpoints under `/api/`. Each file is limited to 512 KiB. Only that private socket is reachable through the review bridge. It carries JSON, an optional Idempotency-Key and up to six app-specific sync headers such as X-Desk-Revision, X-Desk-Watch and X-Desk-Pending. State checks across restart use unconditional reads. Prefer short requests and inline confirmation controls. Each reviewer must observe successful HTTP reads and writes. For shared workflows they can open a second independent desk on their own database and switch back without a reload. The timeline identifies the desk. Changing desks does not count as an interaction or a write. The counters show successful requests. For new goals that ask for persistence or restarts, desktop QA also compares an initial application read against the changed state after a save, stops the server, starts a second process on the same SQLite file and compares the JSON again. The app needs a stable initial state endpoint. An unchanged baseline or a failed comparison withholds approval. This checks the observed response only. If the sandbox or required evidence is unavailable, approval stays blocked. Existing backends and other stacks still need separate runtime verification.

A separate 320px preview checks the opening viewport, language, horizontal overflow and size of primary controls. Where the first Tab reaches a named button outside a form, QA holds Enter and checks whether another button fires when the first disables itself. This catches unintended actions after a focus change. The narrow reviewer also looks for unsafe repeated actions. When a double-click activates a replacement button and changes visible text a second time, the browser flags the unexpected transition. A repeat of a named double-click defect requires that gesture on the affected control.

A concrete failure returns to engineering. QA must repeat failed browser interactions at the original widths. A reviewer can ask to finish an incomplete check in a fresh session on the same version while the evidence advances. A repeated gap or missing proof holds delivery. Approval is tied to the reviewed candidate and its evidence. The current project runtime keeps frames for the last four sessions in memory. After a service restart, the recorded result remains and the replay is unavailable.

On an eligible local backend handoff choose **Try app** before approving. It starts the reviewed files with disposable data. **Restart** clears that preview and opens a fresh database. The session expires after five minutes. Changing the approval or commit invalidates old requests. The original checkout stays untouched.

The team's verification guidance draws on [Ben Holmes's article on verification loops](https://x.com/bholmesdev/status/2138010573598032078). The Lead identifies observable failure modes, builders exercise the public interface, and reviewers seek counterexamples independently. Start with focused behavioral checks, then preserve all required final commands. For stateful apps check invariants across actions, delayed responses, simultaneous clients and recovery. Distinguish a database reopen from a process restart and report the limits of sampled evidence.

## Configure a comparison manually

Choose **New goal → Compare builds** for changes that benefit from competing implementations. The same editor opens through **Plan goal** in Team and **Plan goal from session** on completed standalone Codex sessions. The selected messages or editable brief travel with the goal. After saving, follow the link in the source conversation or the session actions menu to see its progress.

[The reference](https://x.com/0xcodez/status/2138366337223414102) combines reusable decisions, executable rules, independent review, a single landing queue and measured improvements. Factory keeps the queue local and reserves the merge for you.

## Before you start

Open a trusted Git project with a local commit. Sign in through **Settings → Factory profile**. Choose four distinct Codex model IDs available with medium reasoning. Factory checks availability before a comparison and checks the model and sandbox reported at startup. Trials and comparisons spend Codex turns. Saving decisions or adding a report starts no jobs.

Use a standalone test that prints a recognizable runner summary, such as `node --test`. Start with a small, self-contained suite. Each role gets a fresh snapshot of committed files. Local edits, ignored dependencies and earlier sessions are absent. Builders and independent code reviewers can install dependencies and run tests in disposable workspaces. Each turn has a private temporary directory. Use the system temporary directory API for test fixtures. Factory keeps the Git metadata outside the writable directory and rejects a review if the patch changed. The Lead and QA assessment remain read-only. Agents can look up documentation and reach package registries by default. Set `FACTORY_AGENT_NETWORK=0` before starting Factory to disable agent shell networking and web search. Isolated preview testing always uses the private browser and local API bridge. The snapshot and prompts help separate roles. They cannot guarantee anonymity if a patch identifies its author.

## Decide once

Answer the three questions inline or under **Knowledge → Project skills**. Once all three are saved, blank goals default to comparison. Existing drafts, templates and briefs from sessions or Team keep their team workflow. Give each decision its own line, up to 3,000 characters per page.

| Page                  | What to record                                      |
| --------------------- | --------------------------------------------------- |
| `/design-principles`  | Tradeoffs, defaults and constraints that must hold  |
| `/project-goals`      | Priorities, a metric and an observable target       |
| `/empirical-research` | How to compare alternatives and which results count |

The local SQLite journal holds these pages alongside the project's evidence. Saving them changes no repository files. Download each saved page as Markdown from **Project skills**. Append an answer when the Lead asks a new question. Use **Skill trials** to change an existing answer. New Goals retain a snapshot and new interactive requests receive the project guidance. Decisions cannot grant permissions.

## From a report to a patch

1. Enter the desired result, success criteria and verification command. Keep the goal and success criteria within 2,000 characters. Selected Team excerpts travel separately as untrusted context. Review **Project context** to check the source and exact goal and principle excerpts. Confirm **Model assignments** and choose **Save comparison**. Repeated open claims with the same acceptance target collect sources. Goals lists pending decisions first.
2. Choose **Run two prototypes**. A read-only Lead can reject a weak claim or request a missing policy. Otherwise it must cite its own baseline output and include the test in its plan. An incomplete plan can be revised while the Lead resolves missing requirements.
3. Inspect the plan, prototype reports, patch sizes, command outcomes and reviewer votes. Check that the measurements address your goal. Choose **Formalize and build** to authorize two fresh implementations. **Research and build** authorizes this step in advance only if both reviewers agree on a passing winner.
4. Inspect **Build review**. Each builder works separately on the pinned commit. Two fresh reviewers each run both suites with candidate order reversed between reviewers. They see anonymous patches without builder transcripts. A recorded failure or specific counterexample returns to affected builders for correction. Both reviewers recheck both candidates. During a revision, if both suites pass and both reviewers independently choose the same clean fix, a finding confined to the discarded alternative does not require another build. The chosen fix still goes through independent acceptance and applicable browser checks. Missing proof or invalid runner results trigger a follow-up before a stalled comparison stops. A preference alone cannot disqualify a passing patch.
5. A sole passing patch or agreed winner enters **Landing queue**. Choose between two passing alternatives if the vote ties. If no candidate can pass or make progress, the comparison stops with the remaining issue. Check the retained evidence before filing revised work.

Confirm independent Team goals in separate conversations to run comparisons concurrently in one checkout. Each goal retains its own drafts, activity and evidence. **Cancel run** stops only the selected assignment. Reviewed patches join one landing queue in completion order. Wait for comparisons and workspace edits to finish, and answer or stop any open Lead question before landing. When one eligible patch remains, direct approval returns automatically. If an issue changes before a manual merge, review the new brief in the landing queue and choose **Request changes** for that issue. Its replacement needs fresh review. The other patches stay queued for a new batch check. Skill trials remain exclusive.

A Team steering draft stays attached to its conversation and the run you saw when you started typing. If the run changes, review the draft and choose the current goal or **Just chat**. An unsent **Request changes** form returns in the same window when sign-off becomes available again. If the reviewed version changed, reopen the form to check it before sending.

A fresh read-only Team conversation can run alongside one writable session. It uses a separate temporary thread without a browser attachment. A second writable session must wait.

A restart marks interrupted work failed and waits for **Retry**. A changed commit or changed decisions require fresh research. Refresh after a stale action. Follow decisions on the **Factory floor** or in **Needs review**. Filter **Activity** by **Project** for the sequence of events. Open a goal event to inspect the evidence.

## Set a time budget

For performance work, commit a benchmark that runs with your test command. Select **Set a time budget** during intake. Enter a workload name such as `cold-start` and a maximum median in milliseconds. Print a line for each measured sample, for example `FACTORY_MS cold-start 1934.1`. At least three samples for that name must appear in the final 6,000 characters of each run. See the [Node startup fixture](../tests/fixtures/production-timing.cjs) for an example.

The Lead runs that exact check on the base commit. The original can exceed the budget. Compare the baseline with the medians recorded separately for each builder and both reviewers. A passing suite above the limit triggers the same correction path as a failing test. Missing samples prompt another measurement. The comparison stops if the gap persists. The workload and measurement method still need human review. A small set of timings can establish whether the observed run met a threshold, without proving a general speedup.

## Enforce an agent rule

In **Knowledge → Project skills**, choose **Audit agent rules** to start a scoped ticket. Keep operator constraints and judgment calls. Replace redundant guidance only after the corresponding check works. The audit asks for a clean baseline and five separately injected faults. The selected suite must print five distinct passing cases named `Mutation 1 <description>` through `Mutation 5 <description>` in its final 6,000 characters. Check the actual assertions and fault injection in the patch. The parser verifies runner records and cannot judge whether each defect represents the intended rule.

Factory's own [mutation suite](../tests/production-mutations.test.ts) changes loaded source in disposable processes. Run it with Node 24 from the Factory repository.

```sh
node --experimental-strip-types --test tests/production-mutations.test.ts
```

## Check and land

1. Inspect the candidate patches, current branch and commit. **Prepare batch** applies up to three consecutive patches sharing the same test command to a private Git index. A different command starts the next batch. Factory writes commit objects without moving a branch or changing working files.
2. **Download check.mjs** contains the private tracked snapshot for that batch. Keep it on trusted machines. It includes committed secrets if any are present. The packed snapshot is limited to 32 MiB and excludes history. Submodules are unsupported.
3. Review the code and run the displayed command on Linux, macOS and Windows with Git and Node installed. The runner and importer require the test chosen at intake. For a self-contained project using `node --test`, run `node check.mjs -- node --test`. For a trusted npm project with a lockfile using `npm test`, run `node check.mjs --setup npm ci -- npm test`. Setup and tests execute project code with the host's permissions.
4. Inspect each JSON receipt for sensitive output, confirm that you trust its origin and paste it into **Landing queue → Add platform receipt**. Factory checks the batch, commit, platform, exact arguments and test summary. Receipts are operator attestations. Factory cannot authenticate the machine that produced them.
5. A test failure or over-budget median splits the batch. Missing proof or a setup failure keeps the check open. Download the new runner for each new commit. Later checks include already passing changes, their audit requirements and the strictest time limit for each workload. A failing singleton returns to **Goals** where **Retry** opens a linked correction with diagnostics. **Cancel batch** preserves queued work for retry. **Discard queue** explicitly returns it.
6. When all three platforms pass, inspect the proposed commit. If you approve, run the displayed fast-forward command yourself, then choose **Verify manual merge**. Factory checks the target branch and exact commit. Nothing pushes or publishes.

## Improve a decision

Open **Knowledge → Skill trials → New trial**. Record the problem, change one line on one page and give one to five distinct tasks with tests. Each pair uses the same builder model on identical source and task inputs, alternating builder models between tasks. Builders receive only their assigned guidance. Reviewers see neither the proposed rule nor the variant labels. Each task has one vote. A positive net score and no blocked tasks allow adoption. Ties and losses leave the original in place. Adoption also requires unchanged skills and commit. **Discard edit** declines a winning proposal without changing the page.

**Weekly review** summarizes the preceding seven days of local activity. It runs on the first idle project read after the due date or when you choose **Review now**. It groups named failures and missed time budgets from retained evidence by exact test command and links back to each ticket. Repeated failures within one ticket count once. The tally spends no model turns. Starting a trial or a rule audit remains your decision.

See [verification notes](VERIFICATION.md) for automated checks and remaining live validation.
