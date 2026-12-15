# AGENTS.md

Guidance for AI coding agents working in this repo — loaded automatically.

**Instruction files**: `CLAUDE.md` at the repo root is a companion file, *not* auto-loaded once this file exists — read it on demand. It covers the full architecture walkthrough, docs translation/i18n guidelines, and extended headless-app recipes (clipboard, downloads, trials, export modal).

## UI copy style (user-facing strings)

- Write **neutral statements about state or behaviour**, not first-person narration: no "we", "we'll", "we found" in button labels, tooltips, alerts, helper text. `Resolved /path/to/key`, `No ssh config at ~/.ssh/config`, `Falls back to User from ~/.ssh/config`. Don't anthropomorphise the app or address it as reporting back.
- Applies to copy only — code comments may use "we". More examples in CLAUDE.md § "UI Copy Style". Read before editing UI strings or docs prose.

## Setup

- pnpm workspaces monorepo: `apps/studio` (Electron app), `apps/ui-kit` (`@beekeeperstudio/ui-kit`). Install from root: `pnpm install`. Toolchain pinned in `mise.toml`: Node 24, pnpm 12.
- pnpm's `node_modules` is strict — a workspace can only import what its own `package.json` declares. Add deps with `pnpm -F beekeeper-studio add <pkg>`, not by relying on transitive installs. Deps with native builds/postinstall scripts also need an entry in `allowBuilds` (`pnpm-workspace.yaml`).
- Some dependencies are GitHub tarballs from other `beekeeper-studio/*` repos (xel, noty, ini, cassandra-knex, node-sqlanywhere, vue-web-component-wrapper). Restricted proxies return 403 until those repos are attached to the session read-only.

## Layout boundaries

- All four entrypoints — main, preload, renderer, utility — live in `apps/studio/src-commercial/entrypoints/*.ts`, **even for community builds**.
- Commercial code lives under `src-commercial/{backend,handlers,lib}` (alias `@commercial`). **License guard:** nothing under `src/` may import from `@commercial` or src-commercial; CI enforces this with `bin/check-for-src-commercial.sh`.
- ui-kit: `apps/ui-kit/lib/` is committed *source* (Vue components), built into `apps/ui-kit/dist/`. Subpath imports (`@beekeeperstudio/ui-kit/vue/*`) resolve against the built dist, so run `pnpm lib:build` before studio tests/e2e that touch them. In vitest only, bare `@beekeeperstudio/ui-kit` is aliased to the source in `lib/index.ts`.
- Aliases (vite/vitest): `@` → `src`, `@shared` → `src/shared`, `assets` → `src/assets`, `@commercial` → `src-commercial`. `@bksLogger` resolves per build: esbuild main/preload → `mainLogger`, utility → `utilityLogger`, vite renderer → `rendererLogger`; vitest and tsc get an ambient `.d.ts`.
- Renderer dev server: port **3003**, `strictPort` (fails loudly if taken).

## Commands

Run from root unless noted; `-F beekeeper-studio` targets the studio workspace.

| Task | Command |
| --- | --- |
| Dev (hot reload) | `pnpm bks:dev` |
| Full build | `pnpm bks:build` |
| UI kit only | `pnpm lib:build` |
| Unit tests (studio + ui-kit) | `pnpm test:unit` |
| Lint | `pnpm all:lint` |

- **Single spec**: from `apps/studio`, pass a path-substring filter as an argument, e.g. `pnpm test:unit tests/vitest/unit/foo.spec.ts` or `pnpm vitest:integration <path>`. Same pattern for `test:e2e` (Playwright).
- **Vitest runs inside Electron**: every test script is `ELECTRON_RUN_AS_NODE=1 pnpm electron node_modules/vitest/vitest.mjs …` because native modules are compiled against Electron's ABI. Plain `npx vitest` / bare `pnpm vitest` breaks on native deps — always go through the package scripts.
- There is **no typecheck script** and CI runs no `tsc`; TypeScript errors surface only in the editor or via builds (esbuild/vite don't typecheck).

## Tests (`apps/studio/tests/`)

- Unit: `tests/vitest/unit/**` — jsdom environment pinned to `http://localhost`.
- Integration: `tests/vitest/integration/**` — node environment. DB specs under `integration/lib/db/clients/*.spec.*` spin up Docker containers via testcontainers; spec files run **sequentially** (`fileParallelism: false`, shared ports) and `hookTimeout` is 120s for container startup.
- `pnpm vitest:ci` = integration suite minus `lib/db/**` → the fast, no-Docker verification pass. This is exactly what CI's "Non-DB Integration Tests" job runs; prefer it for focused checks after a change.
- Full DB integration from repo root: `pnpm test:integration apps/studio/tests/vitest/integration/lib/db/clients/<db>.spec.ts` (paths are repo-root-relative; the script strips the prefix). Requires Docker; CI chunks one spec file per matrix job (`bin/get-db-files-as-json.sh`).
- Oracle specs additionally need the instant client: `pnpm test:integration:setup` downloads it to `apps/studio/.instant`; `bin/integration-tests.sh` wires `ORACLE_CLI_PATH`/`LD_LIBRARY_PATH` and fails with instructions when missing.
- CodeMirror specs are excluded from the integration config and have their own (`vitest.codemirror.config.mjs`, jsdom): `pnpm test:codemirror`.

## CI guard scripts (`bin/`) — run locally before pushing

The CI unit job runs these; they fail on things ESLint doesn't catch:

- `check-for-src-commercial.sh` — no commercial imports under `src/` (license boundary).
- `check-for-console-logs.sh` — new `console.log` calls in `src/`/`src-commercial/` must be allowlisted (`bin/allowed-console-logs.txt`). Use `import rawLog from '@bksLogger'` + `log.debug(...)` instead; console.log bypasses the credential redacter. Regenerate allowlist with `--update` only when intentional.
- `check-for-electron-log-imports.sh`, `check-lodash.sh`, `check-for-only-tests.sh`.

## Codegen & hooks

- Editing `apps/studio/default.config.ini` requires regenerating config types: `pnpm bks:config:build` (writes `src/typings/bksConfig.d.ts`). The husky pre-commit hook does this automatically when the `.ini` is staged.

## Docs (`docs/`, MkDocs)

- MkDocs Material + mkdocs-static-i18n in **strict mode**: any warning fails the build, the PR check, and deploy. Verify from the **repo root** (not `apps/studio`): `pip install -r requirements.txt && python -m mkdocs build --strict`.
- Cross-page links must be relative `.md` paths; anchors are lowercased hyphenated heading text. Translated pages use `filename.{locale}.md` suffixes — full rules in CLAUDE.md § "Documentation Translation Guidelines".

## Checking UI changes in the real app

Build (`pnpm build` in `apps/studio`), then launch `dist/main.js` with Playwright's `_electron`, `TEST_MODE=1`, under `xvfb-run -a` when headless. A database without Docker: SQLite (test ids `new-connection` → `connection-type-sqlite` → `connection-type-picker-next`, fill `#Database`). Full recipes for clipboard, downloads, trials, and the export modal are in CLAUDE.md § "Running the App to Check a Change". For end-to-end QA of built AppImages there's the `release-qa` skill (`.claude/skills/release-qa`).

- Git-workspaces e2e (Sección 5 del plan unlocked): `apps/studio/scripts/git-workspaces-e2e.mjs`, run from `apps/studio` under `xvfb-run -a`. It drives the real app headless (connect SQLite → open a git repo → create/edit/save/commit → push → delete → close). Two headless quirks it works around: sidebar heading action icons are `visibility:hidden` until the list group is hovered (app-wide CSS), and Playwright hit-testing flakes against split.js overlays — the script dispatches synthetic clicks for that reason. The native folder picker is stubbed via the component test seam `window.__bksTestOpenDirectory` (set from the page; unset in normal use). Do NOT override `window.main.*` (contextBridge proxy) from the page — assigning to it kills the app.
- Unlocked-edition verification: `apps/studio/scripts/unlocked-edition-check.mjs`, run from `apps/studio` under `xvfb-run -a` after `pnpm build`. Headless A/B-style probe: first-launch has no trial noty/upgrade panel, type picker shows all types unlocked, SQLite connect + query + Edit Data work, title clean, git tab works, renderer menu bar (Titlebar/NewAppMenu) has zero license/upgrade/trial mentions, backup tab opens without an upgrade panel, table context menu has no upsell stars. Note: the renderer menu bar only exists on Linux/Windows here; the native `Menu.getApplicationMenu()` path is mac-only.

## Git remotes

- `origin` = `anibalgh/beekeeper-studio` — the working fork; local `master` tracks it. Push feature branches here.
- `upstream` = `beekeeper-studio/beekeeper-studio` — fetch from here to sync with main.

## Publicar release pipeline

Pushing a commit to `master` whose message contains `publicar` triggers `.github/workflows/publicar-release.yml`: it builds the Windows NSIS installer and the Linux deb, RPM y AppImage on GitHub Actions and attaches them to a release tagged `publicar-<short-sha>` (title = commit subject, body = full commit message). Releases land on `origin` (the working fork), via the workflow's GITHUB_TOKEN. Only the head commit of a push is inspected. `release-published.yml` skips `publicar-*` tags (it mirrors to paid infrastructure — R2, apt/rpm repos, Slack — the fork has no credentials for). The trigger word is plain text (not `@doci`, which GitHub renders as a user mention/tag).

## Active project: unlocked edition (self-built, all features)

Make a self-built binary run 100% ultimate without a license, later replacing Cloud workspaces with Git-backed ones. **Resume protocol lives in `UNLOCKED-EDITION-PLAN.md`** — read it first when continuing this work; state is the checkboxes + `git log` (`plan(T<id>): …` commits). Reference analysis: `UNLOCKED-EDITION-ANALYSIS.md`. One commit per task, code + checkbox together.