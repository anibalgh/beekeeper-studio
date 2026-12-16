// Git-backed workspaces end-to-end (plan T5.4-T5.7, T6.4, T7.4).
// Drives the real app headless: connect SQLite, open a git repo from the
// sidebar tab, create a script, rename a group, edit + Ctrl+S (commit),
// push, delete, then open a SECOND repository and verify per-repo isolation
// (picker, commits land in the right repo), close both.
// The native folder picker is stubbed via the component test seam
// (`window.__bksTestOpenDirectory`), set from the page before use.
import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = '/tmp/opencode/git-e2e';
const REPO = path.join(ROOT, 'repo');
const REPO2 = path.join(ROOT, 'repo2');
const REMOTE = path.join(ROOT, 'remote.git');
const DB = path.join(ROOT, 'e2e.db');

fs.rmSync(ROOT, { recursive: true, force: true });
fs.mkdirSync(REPO, { recursive: true });
execFileSync('git', ['init', '--initial-branch=main', REPO]);
execFileSync('git', ['init', '--initial-branch=main', REPO2]);
execFileSync('git', ['init', '--bare', REMOTE]);
execFileSync('git', ['-C', REPO, 'config', 'commit.gpgsign', 'false']);
execFileSync('git', ['-C', REPO2, 'config', 'commit.gpgsign', 'false']);
execFileSync('git', ['-C', REPO, 'remote', 'add', 'origin', REMOTE]);
fs.writeFileSync(DB, '');

const results = {};
const gitLog = (...args) =>
  execFileSync('git', ['-C', REPO, 'log', '--format=%s', ...args], { encoding: 'utf8' }).trim();
const gitLog2 = (...args) =>
  execFileSync('git', ['-C', REPO2, 'log', '--format=%s', ...args], { encoding: 'utf8' }).trim();

// heading action icons are visibility:hidden until the list group is hovered
// (app-wide sidebar CSS), so hover before driving them
const hoverHeading = async (win) => {
  await win.locator('.git-workspace-tree .list-group').first().hover();
  await win.waitForTimeout(150);
};

const app = await electron.launch({
  args: ['dist/main.js'],
  env: { ...process.env, TEST_MODE: '1' },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1600, height: 1000 });

try {
  // connect SQLite so the core interface (with the git sidebar tab) is mounted
  await win.getByTestId('new-connection').waitFor({ state: 'visible', timeout: 90_000 });
  await win.getByTestId('new-connection').click();
  await win.getByTestId('connection-type-sqlite').click();
  await win.getByTestId('connection-type-picker-next').click();
  await win.locator('#Database').fill(DB);
  await win.getByRole('button', { name: 'Connect' }).click();
  await win.locator('#tab-0').getByRole('textbox').waitFor({ state: 'visible', timeout: 60_000 });
  results.connect = true;

  // stub the native folder picker for the rest of the run
  await win.evaluate((dir) => { window.__bksTestOpenDirectory = dir; }, REPO);

  // open the git sidebar tab. The rail item toggles the pane, so poll: if the
  // pane is not visible after a dispatch, dispatch again (self-correcting).
  let gitTabOpened = false;
  for (let i = 0; i < 8 && !gitTabOpened; i++) {
    await win.locator('[title="Git Scripts"]').first().dispatchEvent('click');
    await win.waitForTimeout(400);
    gitTabOpened = await win.locator('#tab-git').isVisible().catch(() => false);
  }
  results.gitTabOpened = gitTabOpened;
  if (!gitTabOpened) {
    // deterministic fallback: drive the store through the Vue instance
    results.sidebarDiag = await win.evaluate(() => {
      const el = document.querySelector('#interface');
      const vm = el && el.__vue__;
      const store = vm && vm.$store;
      if (!store) return '(no store on #interface)';
      store.dispatch('sidebar/setGlobalSidebarActiveItem', 'git');
      return {
        activeItem: store.state.sidebar.globalSidebarActiveItem,
        primarySidebarOpen: store.state.sidebar.primarySidebarOpen,
      };
    });
    await win.waitForTimeout(400);
    gitTabOpened = await win.locator('#tab-git').isVisible().catch(() => false);
    results.gitTabOpenedViaStore = gitTabOpened;
  }
  await win.screenshot({ path: '/tmp/opencode/shots/e2e-01-after-git-icon.png' });
  results.emptyStateVisible = await win.getByText('No Git repository open').isVisible().catch(() => false);
  results.paneText = await win.evaluate(() => {
    const pane = document.querySelector('#tab-git');
    return pane ? pane.innerText.slice(0, 200) : '(no pane)';
  });

  // open the repository
  await win.getByText('Open repository…').first().dispatchEvent('click');
  await win.waitForTimeout(1_500);
  results.branchBadge = await win.locator('.git-status-row .badge').first().textContent().catch(() => null);
  results.repoEmptyHint = await win.getByText('Repository is empty').isVisible().catch(() => false);
  results.headingActions = await win.evaluate(() =>
    [...document.querySelectorAll('.git-workspace-tree .list-heading a, .git-workspace-tree .list-heading i')]
      .map((el) => el.getAttribute('title') || el.className)
  );

  // create a top-level script through the inline input
  await hoverHeading(win);
  await win.locator('[title="New file"]').first().dispatchEvent('click');
  await win.waitForTimeout(300);
  await win.locator('.git-input-row input').fill('one.sql');
  await win.locator('.git-input-row input').press('Enter');
  await win.waitForTimeout(1_000);
  results.fileRowVisible = await win.locator('.git-row[title="one.sql"]').isVisible().catch(() => false);
  results.commitAfterCreate = gitLog().split('\n')[0] ?? '';

  // groups are directories: a nested path in the inline input creates one
  await hoverHeading(win);
  await win.locator('[title="New file"]').first().dispatchEvent('click');
  await win.waitForTimeout(300);
  await win.locator('.git-input-row input').fill('grp/inside.sql');
  await win.locator('.git-input-row input').press('Enter');
  await win.waitForTimeout(1_000);
  results.groupRowVisible = await win.getByText('grp', { exact: true }).first().isVisible().catch(() => false);
  results.commitAfterGroupCreate = gitLog().split('\n')[0] ?? '';

  // expanding the group lazily lists its files
  await win.locator('.git-row', { hasText: 'grp' }).first().dispatchEvent('click');
  await win.waitForTimeout(800);
  results.nestedFileRowVisible = await win.locator('.git-row[title="grp/inside.sql"]').isVisible().catch(() => false);

  // rename the group through its context menu + inline input (T6.4): the
  // directory move is committed as "Rename group grp → grp2"
  await win.locator('.git-row', { hasText: 'grp' }).first().dispatchEvent('contextmenu');
  await win.waitForTimeout(500);
  await win.getByText('Rename…', { exact: true }).first().dispatchEvent('click');
  await win.waitForTimeout(300);
  await win.locator('.git-input-row input').fill('grp2');
  await win.locator('.git-input-row input').press('Enter');
  await win.waitForTimeout(1_000);
  results.groupRenamedOnDisk =
    fs.existsSync(path.join(REPO, 'grp2', 'inside.sql')) && !fs.existsSync(path.join(REPO, 'grp'));
  results.commitAfterGroupRename = gitLog().split('\n')[0] ?? '';
  results.groupRowAfterRename = await win.getByText('grp2', { exact: true }).first().isVisible().catch(() => false);

  // open the script in the editor: double-click the row
  await win.locator('.git-row[title="one.sql"]').first().dispatchEvent('dblclick');
  await win.waitForTimeout(1_000);
  results.editorTabOpened = await win.getByRole('textbox').first().isVisible().catch(() => false);

  // edit + Ctrl+S => write + commit
  await win.getByRole('textbox').first().click();
  await win.keyboard.type('select 42;');
  await win.waitForTimeout(300);
  await win.keyboard.press('Control+s');
  await win.waitForTimeout(1_000);
  results.commitAfterSave = gitLog().split('\n')[0] ?? '';
  results.fileOnDisk = fs.readFileSync(path.join(REPO, 'one.sql'), 'utf8');
  results.dirtyBadgeGone = !(await win.getByText(/changed/).first().isVisible().catch(() => false));

  // push to the bare remote
  await hoverHeading(win);
  await win.locator('[title="Push to origin"]').first().dispatchEvent('click');
  await win.waitForTimeout(1_500);
  results.remoteLog = execFileSync('git', ['-C', REMOTE, 'log', '--format=%s', 'main'], { encoding: 'utf8' }).trim();

  // ---- multi-repo (T7.4): open a second repository ------------------------
  await win.evaluate((dir) => { window.__bksTestOpenDirectory = dir; }, REPO2);
  await hoverHeading(win);
  await win.locator('.git-workspace-tree .list-heading [title="Open repository…"]').first().dispatchEvent('click');
  await win.waitForTimeout(1_500);
  results.multiRepoOptions = await win.locator('.git-repo-picker option').count();

  // repo2 is now the active one: create a script there
  await hoverHeading(win);
  await win.locator('[title="New file"]').first().dispatchEvent('click');
  await win.waitForTimeout(300);
  await win.locator('.git-input-row input').fill('b-only.sql');
  await win.locator('.git-input-row input').press('Enter');
  await win.waitForTimeout(1_000);
  results.commitBOnlyInRepo2 = gitLog2().split('\n')[0] ?? '';
  results.bOnlyAbsentInRepo1Log = !gitLog().split('\n').includes('Add b-only.sql');

  // switch back to repo1 through the picker: the tree shows repo1's files only
  await win.locator('.git-repo-picker select').selectOption(REPO);
  await win.waitForTimeout(800);
  results.repo1RowsBack = await win.locator('.git-row[title="one.sql"]').first().isVisible().catch(() => false);
  results.bOnlyRowGoneWhileRepo1Active = !(await win.locator('.git-row[title="b-only.sql"]').first().isVisible().catch(() => false));

  // create a script in repo1: the commit must land in repo1's log
  await hoverHeading(win);
  await win.locator('[title="New file"]').first().dispatchEvent('click');
  await win.waitForTimeout(300);
  await win.locator('.git-input-row input').fill('a-only.sql');
  await win.locator('.git-input-row input').press('Enter');
  await win.waitForTimeout(1_000);
  results.commitAOnlyInRepo1 = gitLog().split('\n')[0] ?? '';
  results.aOnlyAbsentInRepo2Log = !gitLog2().split('\n').includes('Add a-only.sql');
  results.bOnlyFileInRepo2OnDisk = fs.existsSync(path.join(REPO2, 'b-only.sql'));

  // delete the scripts through the context menu
  await win.locator('.git-row[title="one.sql"]').first().dispatchEvent('contextmenu');
  await win.waitForTimeout(500);
  await win.getByText('Delete', { exact: true }).first().dispatchEvent('click');
  await win.waitForTimeout(1_000);
  results.commitAfterDelete = gitLog().split('\n')[0] ?? '';
  results.fileGone = !fs.existsSync(path.join(REPO, 'one.sql'));

  await win.locator('.git-row[title="grp2/inside.sql"]').first().dispatchEvent('contextmenu');
  await win.waitForTimeout(500);
  await win.getByText('Delete', { exact: true }).first().dispatchEvent('click');
  await win.waitForTimeout(1_000);
  results.commitAfterNestedDelete = gitLog().split('\n')[0] ?? '';
  results.nestedFileGone = !fs.existsSync(path.join(REPO, 'grp2', 'inside.sql'));

  // close repo1: repo2 stays open (the picker still lists it)
  await hoverHeading(win);
  await win.locator('[title="Close repository"]').first().dispatchEvent('click');
  await win.waitForTimeout(800);
  results.optionsAfterFirstClose = await win.locator('.git-repo-picker option').count();

  // switch to repo2 and close it: the empty state returns
  await win.locator('.git-repo-picker select').selectOption(REPO2);
  await win.waitForTimeout(800);
  await hoverHeading(win);
  await win.locator('[title="Close repository"]').first().dispatchEvent('click');
  await win.waitForTimeout(500);
  results.closedAgain = await win.getByText('No Git repository open').isVisible().catch(() => false);

  console.log(JSON.stringify(results, null, 2));
} catch (err) {
  await win.screenshot({ path: '/tmp/opencode/shots/99-git-e2e-failure.png' }).catch(() => {});
  console.error('FAILED:', err.message);
  console.log(JSON.stringify(results, null, 2));
  process.exitCode = 1;
} finally {
  await app.close().catch(() => {});
}