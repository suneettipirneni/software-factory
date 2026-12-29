# Contributing to Factory

Use a clean Git checkout on Linux or macOS. CI uses Node 24.22.3 and the pnpm version pinned in `package.json` (12.31.0). Use a recent Git with worktree support. Tests use local fixtures and temporary directories. They require no Codex or GitHub login.

## First run

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
tests/fixtures/codex --version
pnpm exec playwright install chromium
pnpm dev:offline
```

Expect `codex-cli test-fixture` from the fourth command. Git should record the fixture with mode `100755`. If an archive lost the executable bit, run `chmod +x tests/fixtures/codex`. Keep the fixture out of your normal shell PATH.

On a fresh Ubuntu machine use `pnpm exec playwright install --with-deps chromium` to install system libraries too. Integration tests launch a browser. Run them as an unprivileged user with Chromium sandbox support. The preview tries installed Chrome first, then Playwright Chromium.

The offline UI uses simulations. See the [README](README.md) to run the local service with a signed-in Codex CLI. The live scripts `tests/live.cjs` and `tests/browser-live.cjs` use real accounts and can spend credits. CI excludes them.

## Check a change

| Command                                       | Coverage                                                          |
| --------------------------------------------- | ----------------------------------------------------------------- |
| `pnpm test`                                   | Unit tests, including in-memory SQLite                            |
| `pnpm test:integration`                       | Local processes, databases, Git repositories and browser handoffs |
| `pnpm run build`                              | Strict TypeScript and the Vite production bundle                  |
| `pnpm test:e2e --forbid-only --reporter=list` | Production build, local server and Chromium                       |

For the Linux CI accessibility checks, run `pnpm build` followed by `pnpm test:accessibility`. The audit opens a disposable workspace in Chromium, scans the navigation pages, GitHub and Team flows and storage panel at 1440 and 320 px, and checks page and dialog widths. It cycles through Map, Reports and Friction with the arrow keys. Set `FACTORY_EVIDENCE` to a private directory to save a new screenshot gallery and `violations.json` per run. Review the screenshots and try keyboard navigation as well. Automated checks cover only a subset of accessibility issues.

For focused checks, run `node --experimental-strip-types --test tests/storage.test.ts` or `pnpm test:e2e tests/source.spec.ts`. Playwright builds the app, prepends the fixture directory to the server PATH, and sets `FACTORY_DB=:memory:`. It owns port 5194 and uses one worker. Run one suite per checkout at a time. Keep the port free and avoid concurrent builds that replace `dist/`. Clear any local `FACTORY_PROJECTS` override before testing.

Factory uses Node's built-in SQLite. Install dependencies on the target platform so esbuild, Vite and Tailwind receive their platform-specific binaries. Keep pnpm's build permissions in `pnpm-workspace.yaml` narrow. For an intentional dependency change, include the updated lockfile.

### Desktop

On Apple silicon, run `pnpm exec install-electron` before `pnpm desktop:package` in a fresh checkout. The locked Electron package provides the installer. Packaging reads the downloaded runtime from `node_modules/electron/dist`. The unsigned app appears in `release/mac-arm64/`. Use `pnpm desktop:build` to check the renderer and the main process bundle without downloading the runtime.

Run `node tests/desktop-smoke.cjs` after packaging to check the unsigned app. Pass the executable path as the first argument for another bundle. The check needs no Codex installation or login. It starts a temporary workspace with its own browser profile and SQLite database, creates a project label, reloads the window and finds the label again. After a normal quit it checks the saved label and confirms zero agent jobs. It removes its temporary files on exit. A timeout or crash fails the check. Rerun the command for a fresh workspace. Use `node tests/desktop-smoke.cjs --check` to test the smoke harness without opening Electron.

## CI and review

[Factory CI](.github/workflows/ci.yml) runs on pull requests, pushes to main or master, and manual dispatches. Each platform starts with a fresh dependency install, verifies the fixture, then runs unit and integration tests. Linux continues through Playwright, accessibility, SQLite backup recovery and the Team workflows. macOS builds the unsigned app, checks the executable and bundled browser driver, then tests persistence and a cold launch with an approved fix. Both paths type check and build the renderer.

Linux divides the browser tests across three isolated runners. Reproduce the corresponding job from the same revision with the command below, substituting `1/3` or `3/3` for the other two Chromium jobs. The `ubuntu-24.04` job runs the middle group plus the Linux integration and workflow checks. Spec files stay together, so group sizes vary. Use the unsharded command above for the complete local suite.

```sh
pnpm test:e2e --forbid-only --reporter=list --shard=2/3
```

After a build, reproduce the Team checks with the local fixture. The last command covers branch review, Team handoff, a failed save, approval, a concurrent edit and both directions of worktree navigation.

```sh
node tests/knowledge-live.cjs
node tests/builder-live.cjs
node tests/builder-live.cjs --from-team --resume-draft
node --experimental-strip-types tests/branch-live.cjs
node --experimental-strip-types tests/branch-live.cjs --repair --new-files
```

After packaging on Apple silicon, append `--desktop` to the last command to check the same journals in Electron. To capture evidence, set `FACTORY_EVIDENCE` to a private folder. See [the workflow guide](docs/DEVELOPER-RUN.md#find-work-across-team-discussions) for the expected results. Keep `--signed-in` out of CI because it spends model turns and the Builder can edit the disposable checkout.

The **Factory verification** check requires all three Linux jobs and the macOS job to succeed. A newer run supersedes older work on the same PR or ref. Inspect the first failing step. Rerun failed jobs for transient download or runner failures. For code failures, reproduce the focused test and push a fix. If verification was cancelled or skipped, check the current revision before starting another run. CI never publishes an app.

For changes to multi-step behavior, name the states, allowed transitions, cancellation and retry rules. Test a late completion after cancellation or replacement as well as the successful path. Keep wire contracts in `shared/`, service code in `server/` and React components near their feature in `src/`. Reuse the shared UI primitives.

In a pull request, describe the user-visible change, include the commands and results, and call out remaining platform gaps. For UI changes include narrow and wide screenshots from a fixture workspace. Remove private paths, prompt contents and credentials from any screenshots or logs.
