# Deliver work with the team

## Start in chat

1. Choose a trusted local Git checkout on **Welcome** and sign in to Codex. Use any channel or DM in **Team chat**. For example, tell a teammate “We charge shipping on an empty cart. Can you fix it?” The floor also opens an editable draft for a delivery manager. Opening a view or draft does not authorize a run.
2. Answer any questions in the conversation. Check the proposed scope and confirm in plain language, such as “Yes, please!” Confirmation authorizes isolated work. A planning question, a board assignment or a **Post only** message does not grant permission to edit the checkout.
3. A manager coordinates engineering, independent review and QA. The team can resolve a tie between passing alternatives, send a failed check back for correction and rerun checks. Guide or stop ongoing work in the thread. The conversation links to the goal and the corresponding issue.
4. Review the result in Team. **Request changes** starts another checked revision. **Approve & merge** fast-forwards the local branch to the reviewed commit. This never pushes or deploys. If the worktree, commit or evidence has changed, resolve the mismatch first. A late blocker holds the merge until cleared. Changing the brief on an issue used to start a goal requires rechecking the revised scope.

A normal reply and a manager planning request can spend Codex turns. After confirmation the staffed path can use up to 36 turns. The budget includes two planning attempts, two stages of up to eight turns each, up to four turns for acceptance and independent review, and up to fourteen for a correction and fresh review. A revision can use up to 40 turns. These are upper bounds per run. Additional replies, retries and rechecks can spend more.

## People, issues and memory

New teams start with 20 named people. Use the roster to search expertise, message someone, bring specialists onto the project or remove them from the rotation. Different people can hold the same role. The floor groups staff by function and pages through groups larger than eight. A planned assignment is distinct from a running turn.

Select a person on the floor or in the roster to follow them. Available staff take coffee breaks and play ping-pong. Managers coordinating the same active delivery and people in linked planning or implementation sessions can meet at the window table. These visits visualize work and availability. They never run an agent or post messages. Independent reviews stay separate. Pause the scene from the camera controls or enable reduced motion to start paused.

Ask a manager to create an epic, plan a sprint, assign and estimate stories, move an issue or flag a blocker. A specific issue code such as `ISS-3` keeps follow-ups attached to the same card. Open **Board** to edit a title or GitHub-style Markdown description, preview formatting, add comments and see activity. **Discuss in Team** prepares an editable draft. Once work starts on an issue, its status follows delivery and its ownership stays with engineering. Editing planning notes on a card created automatically from chat does not redirect the work. Send instructions in the linked conversation.

In Team, say “I prefer short demos” to reuse a preference across checkouts, or begin with “In this project,” to keep it local. Team memory also accepts explicitly saved ideas and workflows. Review or forget them in **Team memory**. The local history aggregates tools and workflows from landed work by stack. It supplies context for future work without transferring whole source files, granting permissions or training a model.

## Watch QA

For new staffed requests the team needs an independent product review before it can offer a change for approval. The lead identifies concrete outcomes and failure cases up front. Builders get the selected prototype’s review findings. QA compares the tested build against the brief.

When the selected change includes an interactive, self-contained root `index.html` up to 512 KiB, a tester exercises the app at 1280 × 800. A second reviewer tries to break a workflow in a fresh 390 × 844 Chromium window without seeing the first tester’s conclusions. Each has up to 18 actions. These checks use browser viewports, not physical phones. Open the updating thumbnail in Team to watch or step through the current session. When the narrow check starts, the desktop summary stays available and the replay switches to the new reviewer.

The isolated preview blocks network access, external resources, persistent storage and outside navigation. For changes without a supported interactive preview, an independent reviewer inspects the selected change and its test evidence. This does not demonstrate a live backend or a running app.

A separate 320px preview checks the opening viewport, language, horizontal overflow and size of primary controls. Where the first Tab reaches a named button outside a form, QA holds Enter and checks whether another button fires when the first disables itself. This catches unintended actions after a focus change. The narrow reviewer also looks for unsafe repeated actions. When a double-click activates a replacement button and changes visible text a second time, the browser flags the unexpected transition. A repeat of a named double-click defect requires that gesture on the affected control.

A concrete failure goes back to engineering for one automatic correction. A failed browser interaction must be repeated at the original width. An incomplete phone review with at least two interactions gets one fresh attempt on the same version. A second inconclusive outcome holds the change for rechecking. A confirmed failure always goes back to engineering or holds delivery. Approval is tied to the reviewed candidate and its evidence. The current project runtime keeps frames for the last four sessions in memory. After a service restart, the recorded result remains and the replay is unavailable.

## Configure a comparison manually

Choose **New goal → Compare builds** for changes that benefit from competing implementations. The same editor opens through **Plan goal** in Team and **Plan goal from session** on completed standalone Codex sessions. The selected messages or editable brief travel with the goal. After saving, follow the link in the source conversation or the session actions menu to see its progress.

[The reference](https://x.com/0xcodez/status/2138366337223414102) combines reusable decisions, executable rules, independent review, a single landing queue and measured improvements. Factory keeps the queue local and reserves the merge for you.

## Before you start

Open a trusted Git project with a local commit. Sign in through **Settings → Factory profile**. Choose four distinct Codex model IDs available with medium reasoning. Factory checks availability before a comparison and checks the model and sandbox reported at startup. Trials and comparisons spend Codex turns. Saving decisions or adding a report starts no jobs.

Use a standalone test that prints a recognizable runner summary, such as `node --test`. Start with a small, self-contained suite. Each role gets a fresh snapshot of committed files. Local edits, ignored dependencies and earlier sessions are absent. Builders have workspace write access with networking disabled. Reviewers and the Lead run read-only. A suite that requires downloading dependencies or writing caches during review can fail here. The snapshot and prompts help separate roles. They cannot guarantee anonymity if a patch identifies its author.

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
2. Choose **Run two prototypes**. A read-only Lead can reject a weak claim or request a missing policy. Otherwise it must cite its own baseline output and include the test in its plan. One incomplete plan gets a fresh attempt.
3. Inspect the plan, prototype reports, patch sizes, command outcomes and reviewer votes. Check that the measurements address your goal. Choose **Formalize and build** to authorize two fresh implementations. **Research and build** authorizes this step in advance only if both reviewers agree on a passing winner.
4. Inspect **Build review**. Each builder works separately on the pinned commit. Two fresh reviewers each run both suites with candidate order reversed between reviewers. They see anonymous patches without builder transcripts. A recorded test failure triggers one correction round for the affected builders. Both reviewers recheck both candidates. Missing proof or invalid runner results stop the comparison. A preference alone cannot disqualify a passing patch.
5. A sole passing patch or agreed winner enters **Landing queue**. Choose between two passing alternatives if the vote ties. If both fail twice the ticket is rejected. Check the retained evidence before filing revised work.

The checkout runs one comparison at a time. **Cancel run** stops the current assignment. A restart marks interrupted work failed and waits for **Retry**. A changed commit or changed decisions require fresh research. Refresh after a stale action. Follow decisions on the **Factory floor** or in **Needs review**. Filter **Activity** by **Project** for the sequence of events. Open a goal event to inspect the evidence.

## Set a time budget

For performance work, commit a benchmark that runs with your test command. Select **Set a time budget** during intake. Enter a workload name such as `cold-start` and a maximum median in milliseconds. Print a line for each measured sample, for example `FACTORY_MS cold-start 1934.1`. At least three samples for that name must appear in the final 6,000 characters of each run. See the [Node startup fixture](../tests/fixtures/production-timing.cjs) for an example.

The Lead runs that exact check on the base commit. The original can exceed the budget. Compare the baseline with the medians recorded separately for each builder and both reviewers. A passing suite above the limit triggers the same correction path as a failing test. Missing samples stop the comparison. The workload and measurement method still need human review. A small set of timings can establish whether the observed run met a threshold, without proving a general speedup.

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
