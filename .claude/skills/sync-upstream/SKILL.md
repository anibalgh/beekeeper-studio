---
name: sync-upstream
description: Inspect, evaluate, and safely merge updates from upstream (beekeeper-studio/beekeeper-studio) into the DarkSite-X fork without breaking UNLOCKED_EDITION, Git Workspaces, CI pipelines, or headless verification gates. Use when checking for new upstream releases/commits, planning an upstream sync, or resolving merge conflicts from upstream.
---

# Sync Upstream into DarkSite-X Fork

Protocol for AI agents and harnesses to check upstream changes (`beekeeper-studio/beekeeper-studio`), assess compatibility with this fork, and merge updates safely without overwriting fork features.

## 0. Hard Rules

1. **Never `rebase` or force-push `master`**: `master` has published `publicar-*` release tags. Always merge in a dedicated branch (`sync/upstream-<tag-or-date>`).
2. **Prefer stable upstream tags** (`vX.Y.Z`) over `upstream/master` unless a specific hotfix commit is requested.
3. **Never drop fork invariants**:
   - `UNLOCKED_EDITION` gating (`src/common/edition.ts`, `LicenseKey.ts`, `licenseHandlers.ts`, `update_manager.ts`, `MenuBuilder.ts`, `NativeMenuActionHandlers.ts`).
   - Multi-repo Git Workspaces (`GitWorkspaceService.ts`, `gitWorkspaceHandlers.ts`, `GitWorkspacesModule.ts`, `GitWorkspaceTree.vue`, tab identity `(gitRepoPath, gitPath)` in `TransportOpenTab.ts` / `CoreTabs.vue` / `TabQueryEditor.vue`).
   - Cloud UI removal (`WorkspaceSidebar` / `CoreAccountButton` / `credentials/load` on mount stay removed).
   - CI & packaging wiring (`publicar-release.yml`, `unlocked-edition-gate.yml`, `release-published.yml` guard, `BKS_LINUX_TARGETS`, `BKS_MAC_NO_NOTARIZE`, `WIN_CSC_*`).

---

## 1. Check & Triage Upstream (Read-Only First)

Ensure `upstream` remote exists and fetch tags/branches:

```bash
git remote get-url upstream || git remote add upstream https://github.com/beekeeper-studio/beekeeper-studio.git
git fetch upstream --tags
```

Inspect what changed since the last merged upstream base:

```bash
# Find latest common ancestor with upstream/master or target tag <target>
git merge-base HEAD <target>

# List upstream commits and touched files
git log --oneline $(git merge-base HEAD <target>)..<target>
git diff --stat $(git merge-base HEAD <target>)..<target>
```

### Overlap check (predict conflicts before merging)

Compare upstream's changed files against the fork's modified surface:

```bash
# Files modified in fork vs upstream
git diff --name-only $(git merge-base HEAD <target>)..HEAD

# Intersection (files touched by BOTH fork and upstream)
comm -12 \
  <(git diff --name-only $(git merge-base HEAD <target>)..HEAD | sort) \
  <(git diff --name-only $(git merge-base HEAD <target>)..<target> | sort)
```

Also inspect upstream commits for **new** features that could bypass existing fork gates:
- New DB types or connection forms → verify they don't add hardcoded `isCommunity` / `upgradeModal` locks missed by `UNLOCKED_EDITION`.
- New menu items in `MenuBuilder.ts` / `NativeMenuActionHandlers.ts` → verify no license/trial/update items leak into the menu.
- New `LicenseStatus` fields in `LicenseKey.ts` / `licenseHandlers.ts` → ensure the synthesized key/status in `keysToStatus()` populates them safely.
- New Cloud workspace entrypoints in `ConnectionSidebar.vue`, `GlobalSidebar.vue`, `ConnectionInterface.vue` → keep them detached from UI.

---

## 3. Merge in an Isolated Branch

```bash
git checkout -b sync/upstream-<tag-or-date> master
git merge --no-ff --no-commit <target>
```

Resolve conflicts using this surface map:

| Surface | Files | Resolution rule |
|---|---|---|
| **Version & scripts** | `package.json`, `apps/studio/package.json` | Keep `LC_ALL=en_US.UTF-8` on `test:unit`, `typecheck` / `all:typecheck`, `cross-env BKS_LINUX_TARGETS=...` on `bks:build`. Bump fork version above upstream if upstream bumped higher. |
| **Config** | `apps/studio/default.config.ini` | Keep `officialDisabled = false`. After resolving, run `pnpm bks:config:build` to regenerate `src/typings/bksConfig.d.ts`. |
| **Licensing & updates** | `src/common/edition.ts`, `LicenseKey.ts`, `licenseHandlers.ts`, `update_manager.ts`, `MenuBuilder.ts`, `NativeMenuActionHandlers.ts` | Merge upstream logic/fields into `computeKeysStatus()`, preserve `UNLOCKED_EDITION` short-circuits and `manageUpdates` / menu guards. |
| **Git Workspaces hooks** | `App.vue`, `CoreTabs.vue`, `TabQueryEditor.vue`, `TransportOpenTab.ts`, `AppEvent.ts`, `GlobalSidebar.vue`, `CoreSidebar.vue`, `SidebarModule.ts`, `store/index.ts` | Preserve `gitWorkspaces` registration, `restore` on mount, `openGitFile` / `closeGitRepoTabs`, `(gitRepoPath, gitPath)` matching, and `loadGitFile` / `saveGitFile`. |
| **Cloud UI removal** | `ConnectionSidebar.vue`, `GlobalSidebar.vue`, `ConnectionInterface.vue` | Keep `<workspace-sidebar/>`, `<core-account-button>`, and `credentials/load` removed from UI. |
| **Packaging & CI** | `electron-builder-config.js`, `.github/workflows/*` | Preserve `BKS_LINUX_TARGETS`, `BKS_MAC_NO_NOTARIZE`, `WIN_CSC_*`, `publicar-release.yml`, `unlocked-edition-gate.yml`, and `publicar-*` skips in `release-published.yml`. |
| **Docs & fork notes** | `README.md`, `CLAUDE.md`, `AGENTS.md`, `UNLOCKED-EDITION-PLAN.md` | Keep fork documentation and plan intact. |

Stage resolved files and commit the merge:

```bash
git commit -m "chore(sync): merge upstream <target>"
```

---

## 4. Mandatory Verification Gate

Run **every** step below before merging `sync/upstream-*` into `master`:

### A. Install & build dependencies
```bash
pnpm install
pnpm lib:build
```

### B. Unit tests, lint & CI guards
```bash
pnpm test:unit
pnpm all:lint
bash bin/check-for-src-commercial.sh
bash bin/check-for-console-logs.sh
bash bin/check-for-electron-log-imports.sh
bash bin/check-lodash.sh
bash bin/check-for-only-tests.sh
```
All unit suites (`apps/studio` and `apps/ui-kit`) must pass with 0 failures, `all:lint` must report 0 errors, and all 5 guard scripts must pass.

### C. Production bundle & headless E2E
```bash
cd apps/studio
pnpm build
mkdir -p /tmp/opencode
xvfb-run -a node scripts/unlocked-edition-check.mjs
xvfb-run -a node scripts/git-workspaces-e2e.mjs
```
- `unlocked-edition-check.mjs` must exit `0` with all **9/9 `e_verdict` booleans `true`**.
- `git-workspaces-e2e.mjs` must exit `0` completing create/edit/save/commit/push/multi-repo/delete/close.

---

## 5. Land on `master`

Once all checks pass:

```bash
git checkout master
git merge --no-ff sync/upstream-<tag-or-date>
git branch -d sync/upstream-<tag-or-date>
git push origin master
```

To trigger a new binary release after verifying, create a follow-up commit (or include `publicar` in the commit message) on `master` and push to `origin`.
