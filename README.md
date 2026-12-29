# Software Factory

A single-operator workspace for local Codex sessions. Use the browser or Electron to run a task, coordinate roles, inspect the transcript and review evidence. Start with the [requirements](REQUIREMENTS.md), [workflow catalogue](docs/FEATURES.md) or [verification notes](docs/VERIFICATION.md).

## Install Factory

Factory currently ships from source. The desktop steps below build an **unsigned macOS app** locally. There is no prebuilt installer on GitHub yet. You can also [run Factory in a browser](#run-in-a-browser).

### 1. Get the source

Install [Git](https://git-scm.com/downloads), [Node.js 24](https://nodejs.org/en/download) and [pnpm 11.25.0](https://pnpm.io/installation). In Terminal, run the following commands once.

```sh
git clone https://github.com/suneettipirneni/software-factory.git
cd software-factory
pnpm install --frozen-lockfile
```

### 2. Install the desktop app on macOS

From the `software-factory` folder, download the project's Electron runtime, build the app and reveal it in Finder.

```sh
pnpm exec install-electron
pnpm desktop:package
open -R release/mac*/Factory.app
```

Drag **Factory.app** into **Applications** and open it. On Apple silicon the build is in `release/mac-arm64/Factory.app`. Choose the project folder you want agents to work in. Use **File → Open workspace** to switch projects.

To update, quit Factory, run `git pull --ff-only` in this clone, repeat the dependency install and desktop build, then replace the app in Applications.

### 3. Start your first session

You can browse a project and queue work before signing in. To run an agent, install the [Codex CLI](https://github.com/openai/codex) and sign in with `codex login`. In Factory, choose **New session**, keep **Read only** selected and ask Codex to explain how the project runs its tests. Review the transcript and commands before granting write access to a later task. Live runs use your Codex account.

If the launcher cannot find Codex, check `codex --version` and choose **Check again** in Settings or New session. If Codex works only in Terminal, launch `/Applications/Factory.app/Contents/MacOS/Factory` from that shell. GitHub views optionally use [GitHub CLI](https://cli.github.com/) with `gh auth login`.

### Run in a browser

After [getting the source](#1-get-the-source), run `pnpm dev` from the clone. To work on a different project, use the following command with its absolute path instead.

```sh
FACTORY_WORKSPACE="/absolute/path/to/project" pnpm dev
```

Open [Factory on port 5173](http://127.0.0.1:5173/). This starts Vite with hot reload and the local backend. Stop the server with **Ctrl+C** before opening the same workspace in Electron. Use one editing tab per workspace.

| Command | Use |
| --- | --- |
| `pnpm dev:offline` | UI only, with simulations and local imports |
| `pnpm run factory /absolute/path/to/project` | Build and serve production assets for a chosen workspace |
| `pnpm desktop` | Build and open Electron in the working directory |
| `pnpm desktop:package` | Build an unpacked desktop app under `release/` |

The packaged app prompts for a directory unless `FACTORY_WORKSPACE` is set. File → Open workspace switches folders and stops work in the previous folder after confirmation. `FACTORY_PORT` changes the browser port. Project labels filter work inside the selected directory. Changing a label or connecting a GitHub repository does not change the execution directory.

### Work on a separate branch

Open **Projects & worktrees** beside the project filter. Check the directory, branch, short commit ID and active turns. Pick an existing checkout or create a worktree from the selected commit. New branches start from committed files. Save or separately carry over any uncommitted changes you need. A new worktree may need its own dependency install.

Factory discovers Git worktrees and immediate child projects with supported manifests. Set `FACTORY_PROJECTS` to include additional absolute directories separated by the platform path delimiter. For example, on macOS or Linux run `FACTORY_PROJECTS=/work/api:/work/web pnpm dev`. Created worktrees live under `~/.software-factory/worktrees`. Manage their lifetime with Git.

Switching in the picker leaves existing jobs running in their own checkouts. Each checkout has separate tasks, Team conversations, library, browser control and runner. A stale tab cannot write to a replacement workspace on the same port. Labels inside one checkout organize drafts and simulations. Real runs require the checkout's local project. Git worktrees share objects and refs. They provide separate files and indexes, with the same local user permissions.

## Workspace controls

- Resize navigation or an inner panel by dragging its divider or focusing it and using arrow keys. Double-click an inner divider to reset. Customize workspace changes density, widget order and visibility.
- Select a phase or robot to zoom in. Use left and right to switch phases. Cycle sessions, expand the live transcript, open the inspector or press Escape to return. The scene toolbar controls labels, motion and activity bubbles.
- In Agents use the settings icon to rename a profile, edit instructions and choose a local Codex model and reasoning level. Discovery uses the installed CLI. If discovery fails, manual IDs remain available and the CLI checks them at launch. Goals snapshot these settings. Teams saves reusable pipelines. Team is the conversation workspace.
- Side chats are available when a session matches the open checkout. They start separate read-only Codex threads with bounded transcript context. Switching threads keeps each unsent draft separate while the inspector stays mounted. Each new question or follow-up uses your signed-in account. If another run is editing files, the current workspace may change during the answer.
- Browser opens a local HTTP app such as `http://localhost:3000` in a separate temporary Chrome profile. Install Google Chrome or Playwright Chromium. The backend relays JPEG frames and input. The preview restricts HTTP requests to the selected origin and disables WebSockets. Apps using external resources, development hot reload or cross-origin APIs can behave differently. Resizing the viewport keeps the page session. Only use trusted local apps.
- Choose Ask Codex to share visible text and screenshots for one turn. The experimental Codex app-server tool supports reading, clicking, typing, scrolling, keys and same-origin navigation. Page actions can change data even when filesystem access is read-only. Keep sensitive data out of the preview. Take control revokes subsequent actions. Close the preview to drop its profile.
- Expand Browser activity to see the last 20 actions and who performed them. Check the page before retrying failed input. Factory keeps the error visible through a connection outage and never automatically resends that action. If another turn has taken and returned control since you opened a draft, choose Refresh preview. Verify the image and submit again. Opening a different preview requires a new handoff.

New UI uses the shared shadcn primitives in `src/components/ui`. Compose pages with WorkspacePage and WorkspaceToolbar. Define editor panel proportions in EditorSplit and use SplitPanels for saved sizes, keyboard control and compact layouts.

## Workflows

- **Investigate a file.** Search contents in Codebase and open a result at its line. Pin the relevant lines and add an objective. **Discuss in Team** appends the objective and locations to the existing #engineering draft. Inspect the draft before posting. File contents stay out of the brief. Click a posted location to reopen the current file in the same checkout.
- **Trace a regression.** In Codebase, select a tracked file and choose **File history**. Compare a recent local commit against its first parent. **Add commit to brief** adds the path and commit ID to your editable investigation. History follows the current path for up to 20 commits. It does not follow renames or fetch remote data.
- **Start a session.** Choose New session → Codex, verify the folder, select a role, playbook or references and preview the prompt. Choose Add to queue to retain the draft without launching Codex. Review and launch rebuilds the prompt from the current library. Reports → Queue previews the saved prompt for a configured draft before a batch run. Launch read-only by default. An explicitly enabled write can change this checkout before review. Choose a separate worktree before launch for independent edits. Stopping a job leaves its edits on disk. Stop ends the turn. A follow-up resumes the thread at the same permission level.
- **Supervise.** The floor tracks the sessions in scope. Click a station, orbit, zoom, reset or switch between Factory, Kitchen, Studio and Office. Resize the inspector, expand it for a split diff, then dock it again. Use Cmd/Ctrl K to find work. Sample sessions are optional under Settings.
- **Organize work.** Save filters, search, sorting and board or list layout from Views on Sessions, Needs review and History. Use Cmd/Ctrl K to restore a view in its project. Select multiple matching rows to pin, snooze or export metadata. Select exactly two to compare replies, evidence, command steps and file paths. Open a comparison heading to jump to that session.
- **Find past work.** Search Sessions for a command, output, file path, review reply, check, prompt or answer. Set the project and filters first. Results beyond the session metadata show the matching category and a short excerpt. Select a result to open the corresponding inspector tab.
- **Turn a discussion into a delivery.** In Team, choose **Plan goal** on a saved message. Check the messages to include, enter a goal and success criteria, and choose the pipeline. Only the selected text goes to each agent as background. Longer messages support **Use selection**. The original thread shows handoffs, pending approvals and the final review. Use **Return to source thread** to get back from the agent conversation.
- **Save a brief for later.** Choose **Save draft** in a goal or a Team discussion. In **Goals → Drafts**, reopen the brief, check the pipeline, permissions and source text, then explicitly select **Start goal**. You can save partial briefs from Goals while Codex is unavailable or another goal is running. Changes are saved when you choose Save draft or Start goal. Closing an editor discards unsaved changes. Each checkout stores up to 30 drafts in its local database. Backups include saved drafts.
- **Recover a launch.** If the launch response is lost, **Retry start** resends the original request. After a restart, check Goals for an accepted launch and Drafts for a saved brief. Reopening a draft never starts Codex. A reservation interrupted before dispatch needs explicit resume. If a team or profile has changed, select the current pipeline and review its permissions again. If a linked message changed, remove the original Team context before saving or starting without it.
- **Run a goal.** Enter the desired result and one to twelve checks. Choose one to five cycles. The standard pipeline scopes the work once with Lead. Builder, Tester and Reviewer get independent Codex sessions. Only Builder can receive write access if enabled. Later turns receive recent summaries, command excerpts, failures, changed paths and operator guidance. Missing or failing tests or a missing final pass verdict trigger revision within the budget. Pause waits for the turn to finish. Stop interrupts it. A blocked goal needs explicit resumption. Retrying interrupted work can consume additional turns. Goals continue while the service runs, even without the page open.
- **Review a Builder handoff.** New goals with Workspace writes default to **Review Builder handoffs**. You can change this before launch. Open the request from **Team → Needs you** or **Goals** and inspect the sender, prior report, **Full prompt** and checkout. Choose **Revise handoff** → **Update handoff** to request a new proposal. **Approve & run** authorizes one Builder turn, which can edit files before final delivery review. Each later Builder needs a fresh decision. **Decline & end goal** stops further work and preserves existing edits. Reopen **Decision history** to inspect past decisions.
- **Verify the destination.** For a reviewed write, Factory checks the directory and compares the branch, commit and Git status records again at approval. Refresh after a mismatch. This catches staged changes and changes in reported paths or statuses. It can miss edits to files already marked dirty or untracked, ignored files, nested submodule changes and edits after the check. Plain folders have no Git history to compare. Use a clean worktree for isolated edits.
- **Discuss.** Team supports channels, threads, search, pins, reactions and links to source sessions. Drafts saves up to 200 unsent channel messages and replies per checkout. Reopen a draft from its project, copy it or confirm discard. If the thread disappears, move the text to an empty channel draft. Review a possible matching post before sending again. Use Check on a post to create an editable acceptance check on a session in the same project. The check links to the original message. Ordinary posts stay local. Start discussion explicitly sends the topic and recent replies to selected Codex roles for a bounded read-only exchange. Steer by replying. Keep the initiating page open for continuous handoffs. After a reload Factory can reconnect to the original job and recover its reply. Choose Resume discussion to authorize the next turn. If the launch is unconfirmed, inspect Sessions before retrying to avoid duplicate work. Completed intermediate handoffs go to History.
- **Guide a running turn.** In a direct Codex session, type a correction and click **Steer** while the agent is working. A **Steered by you** message confirms acceptance in that turn. The current command can finish first. Attachments remain follow-ups. If the turn ends, check the transcript before deciding whether to send a separate follow-up.
- **Coordinate from Team.** Open the thread for a running session. **Post** adds a local reply. If exactly one direct session can receive guidance, **Steer session** sends the draft to that job. A confirmed instruction appears in Team and in the session transcript. If delivery is uncertain, retry the original instruction in the composer that sent it. Editing a new draft preserves it through a late acknowledgement.
- **Read agent notes.** Codex can call `factory_team_update` to share a finding, blocker, handoff or progress report. Each turn can add up to four distinct notes. Click **Team thread** in the transcript or **Transcript** on a note to switch views. An active blocker appears in **Needs you** until superseded or the work ends. Discussion and pipeline specialists receive bounded notes as context for the next assignment. Each role must still verify its own results. Side chats stay private to the session.
- **Follow a discussion.** Click **Follow** on a Team post. The Team sidebar and inbox both show Following. Open an unread discussion to jump to its first unseen reply. Visiting the channel leaves followed replies unread. Unfollow from the original thread.
- **Review a branch.** Choose Working tree → Compare branch and select a local or cached remote base. Files shows the changes since the common ancestor. Commits shows the latest 50 commits unique to the current branch. Select up to 20 paths or leave the selection empty for the full range. Marking a file reviewed only updates progress in this browser tab. Choose **Draft review** for an editable Reviewer session or **Discuss in Team** to share the Git references, selected paths and your note. No code is copied into that post. Open **Discuss thread** to give Codex read-only access to inspect the commits. A moved branch requires a fresh comparison.
- **Prepare an isolated fix.** Open a saved branch thread in Team and choose **Prepare isolated fix**. Select up to six replies, name the new branch, describe the change and add checks. Factory creates a separate Git worktree at the reviewed commit and saves the draft there. **Open fix** takes you to the draft or the corresponding goal. Choose a team, explicitly enable edits if needed and approve each writing Builder. The final review includes a refreshable snapshot of tracked changes.
- **Follow a fix in Team.** Expand the branch in the original discussion to see the current role, cycle, completed turns, checks and unresolved review threads. The open panel refreshes every five seconds while the tab is visible. Use **Open fix** to inspect the draft or goal. New repair goals include **Open source thread** to switch back to the same discussion. The source sees an approval summary and revision ID. The review text and files remain in the worktree.
- **Choose what to review.** Open **Current checkout** in Review or Changes. Use **Include** to read an eligible new file and add it to the decision. Inspect the diff, mark it reviewed or start a thread. Removing it leaves the file on disk. Acknowledge any reported exclusions before approving. Ignored additions and changes inside submodules stay outside the comparison.
- **Recheck an approval.** Open **View delivery record**. When new files were included, choose **Preview approved selection** to read their current contents. Factory compares the same selection against the saved revision. A later edit leaves the original decision intact. This local record stores identifiers without copying the preview or creating a Git commit.
- **Deliver the approved fix.** When the preview matches the approval, choose **Deliver fix**. Check the commit, revision, included files and exclusions. **Verify and download** produces a Git patch. **New worktree** → **Create and stage** starts a separate local branch at that commit with just the approved changes staged. Choose **Open worktree** and inspect the index before committing. If staging is incomplete, inspect the existing checkout in **Projects & worktrees**. Factory never automatically resets or retries it.
- **Check delivery from Team.** Open the original discussion or **Project fixes → History**. The counts show how many attempts staged successfully and how many need inspection for the approved revision. Choose **View deliveries → Check status** to compare a worktree with the approved index. **Open** repeats the check and goes straight to the staged diff. You can inspect later edits there, too.
- **Find a delivered worktree.** Open the repair’s final Review or Changes tab and choose **Delivery history**. The last 50 staging attempts stay with that repair, including earlier revisions. **Check status** compares the destination against the exact index expected at delivery. A later edit leaves the earlier result intact. **Open** checks the destination again and takes you to Working tree. If the response was lost, check here before creating another branch. A delivery with no confirmed destination needs manual inspection in **Projects & worktrees**.
- **Recover an interrupted handoff.** If the worktree was recorded but draft confirmation failed, reopen the same thread and choose **Recover draft**. Review the original brief and choose **Finish saving**. For unconfirmed creation inspect **Projects & worktrees** first. Factory leaves any existing branch or files intact.
- **Inspect a checkout.** In Projects & worktrees, use the preview button beside a branch to see staged, unstaged, untracked and conflicted counts without switching. Ahead and behind use existing local references. There is no automatic fetch.
- **Unblock a goal.** If the same test diagnostics recur without a new change or check, the goal can pause before spending another cycle. Review the two session IDs and output, fix the blocker or add guidance, then explicitly resume. The original cycle limit still applies.
- **Delegate from Team chat.** Choose **Delegate** on a message or reply. The brief starts with that message. Open **Thread context** to add individual excerpts, then review the prompt and access before starting. **Source message** returns to the original post. If the message changes, the transcript retains its saved excerpt. Session actions → Follow on factory floor shows the worker and transcript together.
- **Guide a running session.** Open its Team thread. **Post** keeps a message local. **Steer session** sends it to the named Codex session. Use **Choose session** to target a particular worker by session number and title when several are active. An uncertain retry keeps the same recipient and text. A goal can accept guidance for its next eligible turn.
- **Investigate friction.** Codex can file a local report with `factory_report_friction`. Open the friction channel or Friction page for the reporter, original evidence and proposed fix. Select an assignee, queue follow-up work, record the resolution and save a lesson to project knowledge. The reporter stays attached after reassignment.
- **Review revisions.** In Changes, mark individual patches reviewed. Switch between All revisions, Latest only, Unreviewed and Open threads. The arrow jumps to the next unreviewed patch. Marks follow the exact revision across reloads and follow-ups. They help track reading progress and are independent of delivery approval.
- **Discuss a change.** Add a file comment or select lines in the diff gutter. Use **View patch** in Review to return to the original revision. Click a comment marker to focus the discussion. Draft replies stay local across reloads. Post or discard a draft before resolving. **Use notes** adds published feedback from open threads to an editable prompt.
- **Approve locally.** Verify the acceptance checks, explain failed commands and record evidence or attach output. Resolve open threads or request changes. Factory checks the completed job and its prerequisites before confirming approval. If saving fails, review the error and retry. Reopen decisions from History. Approval never publishes code.
- **Plan and reuse.** Start from a template, import Markdown or write a brief. Use level two or three headings to separate packages. Export Markdown or edit the proposed tasks and queue a selection. Save reports explicitly before closing the window. Capture friction as follow-up work or project knowledge. Profiles and playbooks can be reused. The scheduler queues due playbooks and coalesces missed occurrences without spending model credits. Insights filters outcomes and exports metadata.
- **Sequence deliveries.** Use Run in order or per-package dependencies in Reports. In Queue, open a blocker to inspect the prerequisite. Approval requires completed work, checked acceptance items, evidence and closed threads. Preview the next prompt and launch it explicitly. For a failed delivery use Session actions → Queue replacement. The failed attempt stays in History. Pending dependents transfer and checks reset.
- **Reuse a Team decision.** In a project conversation choose **Save to Knowledge**. Select and edit the excerpts, check attribution and save. In New session, search or preview suggestions and explicitly select the notes to send. Suggestions stay local until you attach them and start a real session.
- **Check what Codex received.** Open **Session references** in the inspector to copy the original text or compare revisions. For stale queued work, open **Review and launch** and check **Use current versions** after comparison. If another window changes the note during setup, use **Refresh references** to keep your draft. If agents or playbooks also changed, copy your brief before reloading.
- **Version knowledge.** Use Version history to compare any two revisions and restore the earlier content as a new revision. Editing a reference leaves existing session prompts intact.
- **Triage Team work.** The Team inbox opens on Needs you. Filter by reason, priority text, agent or session ID. Open the thread to act on a blocker or reply. Mark all read clears the unread count. Decisions stay visible until the work changes.
- **Find a fix across discussions.** From the Team sidebar or inbox, open **Project fixes** for the connected checkout. Search by title, branch, channel or revision prefix. **Needs you** brings pending Builder decisions and reviews to the top. **View thread** reveals the source discussion. **Open fix** takes you to the draft or goal in its own worktree. Results cover the loaded pages of 12, newest first. Refresh checks every loaded page.
- **Supervise automations.** Run history tracks each schedule by ID across renames. Inspect due times, missed intervals, manual runs and outcomes. Review draft opens an editable session. Skip this run keeps the occurrence in history. Restore it to the queue without changing future dates. The local clock queues work and waits for an explicit launch. Older sessions without a recorded schedule ID remain accessible in Sessions.
- **Review local changes.** In Working tree, select tracked paths for a draft review. New files start hidden. Choose Preview new file for eligible UTF-8 text up to 192 KiB. Mark each diff reviewed, select the files and use Export patch → Verify and download. Factory re-reads the selected revisions and leaves the index alone. A new file can be exported locally and cannot enter a review draft.
- **Stage a delivery separately.** In Working tree, review and select the files, then choose **Export patch → New worktree**. Enter an unused branch name and click **Create and stage**. Factory checks the reviewed changes against the current commit using a temporary index. It creates a separate local worktree and stages the selected changes there. Use **Open worktree** to inspect it. The source working files and index stay unchanged. Nothing is committed, pushed or uploaded.
- **Recover a transfer.** If the network drops, look under **Projects & worktrees** for your branch before retrying. If a new checkout exists but staging cannot be verified, inspect it manually. Factory preserves the new checkout and any concurrent edits. To change the parent directory for future worktrees, launch the service with `FACTORY_WORKTREES` set to an absolute local directory.
- **Replay a patch.** Staged patches use HEAD, unstaged patches use the current index, and new files require absent paths. A combined patch uses HEAD and requires independent paths. If a file has both staged and unstaged edits, export those groups separately. Use `git apply --check` in a clean matching checkout before applying the download. Review for private data before sharing any patch.
- **GitHub.** Discover the local remote or enter an owner/repository. Inspect issues, pull requests, patches and Actions through the local `gh` CLI. Filter issues and combine up to six into an investigation brief. Inspect PR conversations and prepare a local follow-up draft. Related sessions finds exact GitHub issue and PR URLs in user prompts in the current project filter. Open a matching session from the issue or PR, or confirm that you want a new draft. Links in agent replies and bare issue numbers do not establish a match. GitHub access is read-only.
- **Open an exact item.** Paste a canonical GitHub issue or pull request URL into **GitHub repository** and select **Open item**. This works outside the list of 35 open items. **Browse repository** returns to the open work queues.
- **Bring GitHub into Team.** Choose **Discuss in Team**, a local channel and a note. **Quote description** adds only the selected text, up to 1,600 characters. The local post also stores the title, canonical link, update time and PR head. Sharing starts no agents and publishes nothing to GitHub. **View latest in GitHub** reads the remote item again. **Share update** appends a changed snapshot to the existing thread. The GitHub landing page lists saved discussions for the selected project, including when the CLI is offline.
- **Ask agents in an existing thread.** Choose **Discuss thread** on your saved message. Review the original post and recent saved replies, choose speakers and confirm the read-only turn budget. A pair starts with two turns. Replies stay attached to that message. Unsent drafts stay out of the prompt. For delivery work, **Plan goal** lets you select specific excerpts instead.
- **Triage a large pull request.** Choose **View patch**. Filter by path or unviewed files, mark files viewed and select up to eight for **Draft file review**. Viewed marks last in this window for that exact patch. Factory rechecks the PR before preparing an editable draft, calls out missing files and shortened excerpts, and waits for you to launch it.
- **Diagnose a failed PR check.** Choose **Load checks**, review the failures, then **Investigate failures**. Factory checks the PR head and reads the results again. Review changed failures before proceeding. If the head moved, refresh the repository. The resulting Tester draft stays editable.
- **Investigate a failed workflow.** GitHub → Actions shows the branch, commit and run attempt. Expand jobs and select failures for an editable investigation. If a rerun supersedes the attempt, refresh the repository. The panel uses job and step metadata, leaves raw logs on GitHub and labels partial results. No model starts when you open a draft.
- **Recheck before launching.** New Actions investigations include a saved job selection. Edit the instructions around the generated details. If you change those details, **Restore CI metadata** recovers the last valid draft. Starting a new investigation checks the current GitHub attempt, commit and selected failures again. A temporary access failure leaves the brief available for retry. If the workflow changed, open **View latest run** from the queued session to make a fresh selection. A follow-up uses the original thread. Older text-only drafts have no automatic recheck.
- **Compare a rejected selection.** Choose **Compare latest run** to see whether the attempt, commit, job or failed step changed. The comparison leaves your draft intact. **Undo restore** recovers text typed after an accidental metadata edit.
- **Recover an unconfirmed start.** If the local service loses both acknowledgements for an immediate launch, **Retry same request** reuses the original session number, access and instructions. It may start work if the service never received the request. If you close this dialog, reload and check Sessions before creating new work.
- **Check existing investigations.** In **GitHub → Actions**, open a row under **Related CI work** to inspect a queued investigation, a Codex transcript or a Team discussion turn. If some selected jobs already have sessions, **Draft remaining** focuses the new brief on the others. **Draft all** includes every selection. Matches describe prior activity, which can include failed or stopped sessions. Keep the generated run, attempt, commit and job links in the original instructions if you want the investigation linked after restart.
- **Bring a failing run to Team.** Paste an Actions run or attempt URL into **GitHub repository**, then choose **Open run**. Select one to six failed jobs and choose **Discuss in Team**. Preview the failed steps, add a note and choose a channel. Posting rechecks the selection and saves a local snapshot. **Discuss thread** starts a separate, explicitly confirmed agent review. **View latest run** reopens GitHub details and keeps the original discussion available if the run has been retried.
- **Read logs.** New session → Follow transcript accepts snapshots and, where supported by the browser, a live file handle. Pause, resume or jump to Latest. The worker reads JSONL up to 16 MiB, including Codex and legacy Claude Code formats. Stages are inferred. Hidden reasoning, unsupported records and incomplete lines are omitted. Patch line counts require actual diffs. Imported files and handles are transient. Copying, exporting or explicitly reusing text can preserve it.

## Data and execution boundaries

Factory is a loopback service for a trusted computer. There are no app accounts, hosted environments or multi-user access controls. Real Codex prompts use the configured account, network and model credits. The CLI may retain session history. GitHub reads contact GitHub.

- Each checkout fixes its working directory and starts Codex app-server over stdio. It accepts up to four simultaneous read-only jobs or one exclusive writer. The harness uses fixed sandbox permissions and never approves escalation. Timeouts are 90 seconds for startup, ten minutes idle and one hour total. Event limits are 12 million bytes or 100,000 records per job.
- SQLite and Drizzle store the event journal, tasks, conversations, unsent Team drafts, goals and library under `~/.software-factory/<workspace-hash>.sqlite`. This data is unencrypted and may include prompts, attachments and command output. Do not include secrets. Offline UI state uses browser storage. Use a dedicated `FACTORY_DB` for isolated testing or `:memory:` for ephemeral runs.
- One service owns a database at a time. On first open after upgrade the database binds to its checkout. When you use an existing `FACTORY_DB`, open its original directory first. An explicit database bound to a different checkout is rejected. If you replace a Git repository in place, reopen the workspace. A replacement Git metadata directory gets a separate default history. Switching branches in the same repository keeps the current history.
- Factory records the session and the job together before launching Codex. If a window closes during launch, reopen the same checkout and find the session in Sessions. A surviving job reattaches to the original journal. A restart preserves recorded events, flags interrupted jobs and blocks automatic continuation. The local service checks each collection's revision before saving. A stale editor can download a private JSON backup of unsaved collections. **Keep both and reload** combines independent edits. Overlapping edits, deletions and preferences require manual review. To keep the version already on disk, choose **Use saved version**, then confirm. Reloading can clear transient forms. Saved Team drafts survive. Separate database overrides bypass shared workspace coordination. Never run independent writers against the same checkout.
- The React renderer uses shadcn, AI Elements, AI SDK, Streamdown, Motion, Pierre Trees and Diffs and React Three Fiber. The desktop renderer has no Node integration. Main process code lives in `desktop/`, the runner and storage in `server/`, and wire contracts in `shared/`.

## Recover an unsaved change

Open **Workspace details → Storage** or select the warning in the toolbar. Factory checks the checkout and journal volumes separately. It warns below 1 GiB and flags critical space below 64 MiB. These readings are advisory. A missing reading means capacity is unknown.

- **Save failed**. Keep this window open. Download a private JSON copy if needed, free space or restore access, then retry the affected collection. The copy contains all unsaved collections and may include prompts and attachments. It is for manual recovery.
- **Workspace changed**. If another collection failed, retry it first. Review the current conflict before merging or discarding. A reload can lose other open drafts.
- **Journal pending**. Keep the local service running. A terminal event is still in memory. A backup only includes committed data. After restoring write access, use **Retry journal** to confirm the outcome without launching another turn. If the response is lost, use **Refresh storage** to check. A restart can leave the session interrupted.

## Back up and recover a workspace

Open **Workspace details → Local backups** in a disk-backed workspace. **Create backup** waits for pending saves in this window, then captures the committed SQLite journal for this checkout. You can keep working during the copy. The receipt reports the actual job, event and goal counts and warns about unfinished turns. The service checks that the destination has room for the database plus 64 MiB of headroom.

Backups include private prompts, attachments, Team discussions and command output in plain text. Keep them private. They exclude Git files, browser storage, unsent forms and Codex's own thread history. Factory keeps the files locally in `<database>.backups/<id>/`. The picker shows the latest 20 backups. Older copies stay on disk. Keep `receipt.json` and `factory.sqlite` together. A copy on the same disk cannot protect against a disk failure.

**Create recovery copy** verifies the selected file and checkout, then prepares a separate `recovery.sqlite`. If the original database cannot open, run the following from Factory's source directory with a trusted backup you created.

```sh
pnpm run recover "/path/to/original/checkout" "/path/to/backup-folder/factory.sqlite"
```

Stop the original service and use the returned path with the same checkout as the root. To return to the original journal, stop the recovery service and restart with your original settings.

```sh
FACTORY_DB="/path/to/recovery.sqlite" FACTORY_WORKSPACE="/path/to/original/checkout" pnpm dev
```

Use **Sessions → Filter → Recovered** to see restored jobs or **Interrupted** for unfinished turns. Factory retains the transcript and detaches the original Codex thread, which may have continued since the snapshot. **Open as new draft** lets you review the original instructions and access before launching. Inspect the current working tree first, especially if a writer was active. No code rolls back during recovery.

## Check the build

```sh
pnpm test
pnpm test:integration
pnpm run build
pnpm exec playwright install chromium
pnpm test:e2e
```

For the signed-in desktop delivery test including workspace writes, see the [developer workflow runbook](docs/DEVELOPER-RUN.md).

The browser suite builds the app on port 5194 using a deterministic CLI fixture and an in-memory database. The file-following test supplies a browser-managed file handle. Integration tests exercise process failures and temporary SQLite databases.

After `pnpm build`, use `node tests/startup.cjs` for three fresh Chromium profiles with seeded sessions. It writes screenshots, script sizes, paint times and transcript opening times to a temporary folder. See the [live runbook](docs/DEVELOPER-RUN.md) for signed-in checks.

For a **paid, real-account** read-only smoke test, quit any running Factory desktop instance first. After packaging on Apple silicon, run the command below. It opens Electron, runs a short Codex session against this checkout, records screenshots and a DOM timeline in a temporary directory, and checks for incremental replies, worker movement, testing and review.

```sh
node tests/live.cjs "$PWD/release/mac-arm64/Factory.app/Contents/MacOS/Factory"
```
