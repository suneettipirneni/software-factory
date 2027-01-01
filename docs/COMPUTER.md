# Mac computer use

Open **Settings → Computer use** in the macOS desktop build. Web clients have no desktop bridge. Both permissions start off.

- **Allow app…** lets the current checkout launch a selected installed app by ID without files or arguments. Revoke individual launch permissions in Settings. Opening an app does not approve input.
- **Allow for 10 minutes…** starts a full computer access session after a native confirmation. First enable Accessibility and Screen & System Audio Recording for Factory in System Settings → Privacy & Security. Choose **Recheck permissions** or restart Factory if macOS requests it. Factory checks those rights without granting them. Development builds run under Electron.

Before starting control, close private windows, hide notifications and use a disposable account for sensitive projects. Any new workspace-write job in this checkout during the session can request a screenshot of the entire primary display, including unrelated apps and notifications. Screenshots go to Codex as model input and can remain in the conversation. No audio is requested. Read-only jobs and side turns cannot use control. Isolated comparison jobs, including QA, receive no desktop tool. Older conversations may need a new thread to get the updated tool schema.

Bring the intended app forward and ask an agent to perform a specific task. Check the project path and application in the native input prompt. Approval covers all foreground windows of that running app for the rest of this session. Approval sends no input. Refocus the intended app and let the agent request a new screen image before retrying. A relaunched process requires fresh approval. Declining ends the session.

**Stop control** in Settings or **Stop Factory control** in the Mac menu bar ends the session immediately. Changing checkouts, closing the workspace or reaching ten minutes also ends it. Stop cannot undo input already sent or recall earlier screenshots. Launch permissions are independent. Revoke macOS rights separately in System Settings.

## Boundaries

Before each input, the agent must request a fresh screenshot. A screenshot can authorize one input by that same job for up to 15 seconds. Factory checks the foreground process, focused window and focused element across capture and immediately before sending the event. A change to these identities, a new screenshot, a confirmation prompt or a failed input invalidates the observation. If macOS cannot identify the target, the image is for viewing only. The checks cannot guarantee unchanged content inside a window or prevent changes between the last check and delivery.

The tool supports primary-screen snapshots, single left clicks, vertical scrolling, short single-line text and a limited set of navigation keys. Factory sends events to the approved foreground process. Some apps ignore synthetic events or expose incomplete accessibility information. Inspect the resulting screen before relying on the change.

This is a high-trust permission. Input can change files outside the checkout, submit forms and use signed-in accounts. Factory excludes its own window, System Settings and several common command and automation apps. An approved app may still expose commands, external actions or other sensitive controls. Avoid approving any app with those capabilities. Keep merges and publication under human control. The desktop tool does not change Codex sandbox settings or authorize delivery decisions.

The macOS desktop build compiles an in-process Node-API module using Apple command line tools and the Node headers under the active Node installation. The packaged app loads it from Resources. The browser and service builds do not require the module.
