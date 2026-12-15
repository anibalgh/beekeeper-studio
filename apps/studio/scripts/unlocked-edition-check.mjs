// Unlocked-edition headless verification (plan T2.2 / T4.2).
// Run from apps/studio under xvfb-run: TEST_MODE puts the user dir at ./tmp.
import { _electron as electron } from 'playwright';
import fs from 'node:fs';

const SHOTS = '/tmp/opencode/shots';
fs.rmSync(SHOTS, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });

// Fresh first-launch state (apps/studio/tmp is gitignored TEST_MODE user dir)
fs.rmSync('tmp', { recursive: true, force: true });
const dbFile = `/tmp/opencode/unlocked-check-${Date.now()}.db`;
fs.writeFileSync(dbFile, '');

const results = {};
const app = await electron.launch({
  args: ['dist/main.js'],
  env: { ...process.env, TEST_MODE: '1' },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1600, height: 1000 });

try {
  const shot = (name) => win.screenshot({ path: `${SHOTS}/${name}.png` });

  // Wait for the connection screen and let toasts/modals settle
  await win.getByTestId('new-connection').waitFor({ state: 'visible', timeout: 90_000 });
  await win.waitForTimeout(3_000);

  // A) First launch: no trial noty, no upgrade panel, nothing mentioning a trial
  results.a_firstLaunch = {
    notyCount: await win.evaluate(() => document.querySelectorAll('.noty').length),
    bodyMentionsTrial: await win.evaluate(() => /free trial|start.{0,20}trial/i.test(document.body.innerText)),
    upgradePanelCount: await win.evaluate(() => document.querySelectorAll('.upgrade-panel').length),
  };
  results.titlesBeforeConnect = await app.evaluate(
    ({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getTitle())
  );
  await shot('01-connection-screen');

  // B) Type picker: premium databases unlocked (no lock icons), all types present
  await win.getByTestId('new-connection').click();
  await win.waitForTimeout(1_000);
  results.b_picker = await win.evaluate(() => {
    const modal = document.querySelector('.vue-dialog') ?? document.body;
    const types = [...modal.querySelectorAll('[data-testid^="connection-type-"]')];
    return {
      typeCount: types.length,
      lockIcons: [...modal.querySelectorAll('i.material-icons')]
        .filter((i) => i.textContent.trim() === 'lock').length,
      premiumPresent: ['oracle', 'mongodb', 'duckdb', 'clickhouse', 'cassandra', 'snowflake', 'dynamodb']
        .every((t) => !!modal.querySelector(`[data-testid="connection-type-${t}"]`)),
    };
  });
  await shot('02-type-picker');

  // C) Connect SQLite and run a query
  await win.getByTestId('connection-type-sqlite').click();
  await win.getByTestId('connection-type-picker-next').click();
  await win.locator('#Database').fill(dbFile);
  await shot('03-sqlite-form');
  await win.getByRole('button', { name: 'Connect' }).click();

  const tab = win.locator('#tab-0').getByRole('textbox');
  await tab.waitFor({ state: 'visible', timeout: 60_000 });
  await tab.click();
  await win.keyboard.type("create table unlocked_check (id integer); insert into unlocked_check values (1), (2);");
  await win.keyboard.press('Escape'); // dismiss autocomplete so Run isn't swallowed
  await win.getByRole('button', { name: 'Run' }).first().click();
  await win.waitForTimeout(2_500);

  // D) Core interface checks
  results.d_connected = {
    upgradePanelCount: await win.evaluate(() => document.querySelectorAll('.upgrade-panel').length),
    notyCount: await win.evaluate(() => document.querySelectorAll('.noty').length),
    bodyMentionsTrial: await win.evaluate(() => /free trial|free version/i.test(document.body.innerText)),
    editDataButtonVisible: await win.getByText('Edit Data', { exact: true }).first().isVisible().catch(() => false),
  };
  results.titlesAfterConnect = await app.evaluate(
    ({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getTitle())
  );

  // Editable-results flow: replace the tab content entirely (select-all first,
  // otherwise CodeMirror inserts mid-text and the statements interleave)
  await tab.click();
  await win.keyboard.press('Control+a');
  await win.keyboard.type('select * from unlocked_check;');
  await win.keyboard.press('Escape');
  await win.getByRole('button', { name: 'Run' }).first().click();
  try {
    await win.getByRole('gridcell', { name: '1', exact: true }).first().waitFor({ state: 'visible', timeout: 15_000 });
    results.d_connected.queryResultVisible = true;
  } catch {
    results.d_connected.queryResultVisible = false;
  }
  await win.waitForTimeout(1_500); // footer buttons mount with the result grid
  results.d_connected.editDataButtonVisible = await win
    .locator('#edit-data-btn')
    .first()
    .isVisible()
    .catch(() => false);
  await shot('04-core-interface');

  // F) Paid plugins (AI shell / ER diagram) available as tabs, not gated
  try {
    await win.locator('.add-tab-dropdown').first().click();
    await win.waitForTimeout(800);
    const text = await win.evaluate(() => document.body.innerText);
    results.f_plugins = {
      aiShell: /ai shell/i.test(text),
      erDiagram: /er diagram/i.test(text),
    };
    await shot('05-new-tab-dropdown');
    await win.keyboard.press('Escape');
  } catch (e) {
    results.f_plugins = { error: e.message };
  }

  // G) Git scripts sidebar tab (T5.4): icon in the global rail, pane opens,
  // closed-state offers open/init. The native folder picker itself is driven
  // in T5.7's end-to-end pass.
  try {
    await win.locator('[title="Git Scripts"]').first().click();
    await win.waitForTimeout(800);
    const paneText = await win.evaluate(() => {
      const pane = document.querySelector('#tab-git');
      return pane ? pane.innerText : '(no #tab-git pane)';
    });
    results.g_gitTab = {
      paneVisible: await win.locator('#tab-git').isVisible().catch(() => false),
      hasEmptyState: /No Git repository open/.test(paneText),
      hasOpenButton: /Open repository…/.test(paneText),
      hasInitButton: /Initialize repository…/.test(paneText),
    };
    await shot('06-git-tab');
  } catch (e) {
    results.g_gitTab = { error: e.message };
  }

  // H) Renderer menu bar (Titlebar/NewAppMenu on Linux/Windows; the native
  // MenuBuilder path is mac-only): no license/upgrade/trial mentions anywhere
  try {
    results.h_menu = await win.evaluate(() => {
      const topLabels = [...document.querySelectorAll('.flyout-nav .menu-bar > .top-menu-item .label')]
        .map((e) => e.textContent.trim());
      const itemLabels = [...document.querySelectorAll('.flyout-nav .menu-item .label')]
        .map((e) => e.textContent.trim());
      const all = [...topLabels, ...itemLabels];
      return {
        topLevel: topLabels,
        mentionsLicense: all.filter((l) => /license/i.test(l)),
        mentionsUpgrade: all.filter((l) => /upgrade/i.test(l)),
        mentionsTrial: all.filter((l) => /trial/i.test(l)),
        totalItems: all.length,
      };
    });
  } catch (e) {
    results.h_menu = { error: e.message };
  }

  // I) Premium surfaces in the connected view: backup tab opens without an
  // upgrade panel; table context menu has no "stars" upsell icons
  try {
    results.i_premium = {};
    // Tools > Create a Database Backup via the DOM menu bar
    const clicked = await win.evaluate(() => {
      const items = [...document.querySelectorAll('.flyout-nav .menu-item')];
      const target = items.find((li) => /Create a Database Backup/i.test(li.textContent));
      if (!target) return false;
      const a = target.querySelector('a');
      (a ?? target).dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      return true;
    });
    await win.waitForTimeout(1_500);
    results.i_premium.backupTabClicked = clicked;
    results.i_premium.backupUpgradePanel = await win
      .evaluate(() => document.querySelectorAll('.upgrade-panel').length);
    await shot('07-backup-tab');

    // right-click the created table in the sidebar: context menu without stars
    await win.locator('[title="Database"]').first().dispatchEvent('click');
    await win.waitForTimeout(800);
    await win.getByText('unlocked_check', { exact: true }).first()
      .waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
    const row = win.getByText('unlocked_check', { exact: true }).first();
    if (await row.isVisible().catch(() => false)) {
      await row.dispatchEvent('contextmenu');
      await win.waitForTimeout(600);
      results.i_premium.contextStarsIcons = await win.evaluate(
        () => [...document.querySelectorAll('.x-menu i.material-icons, [class*="menu"] i.material-icons')]
          .filter((i) => i.textContent.trim() === 'stars').length
      );
      await shot('08-table-context-menu');
      await win.keyboard.press('Escape');
    } else {
      results.i_premium.tableRowFound = false;
    }
  } catch (e) {
    results.i_premium = { ...(results.i_premium ?? {}), error: e.message };
  }

  // E) license status straight from the store, via main-process IPC-free probe:
  // read what the renderer computed off the window title + a DOM-attached vue root
  results.e_verdict = {
    noTrialOnLaunch: results.a_firstLaunch.notyCount === 0 && !results.a_firstLaunch.bodyMentionsTrial,
    pickerUnlocked: results.b_picker.lockIcons === 0 && results.b_picker.premiumPresent,
    titleClean: [...(results.titlesBeforeConnect ?? []), ...(results.titlesAfterConnect ?? [])]
      .every((t) => !/Free Trial|Free Version/.test(t)),
    connectedClean: results.d_connected.upgradePanelCount === 0 && !results.d_connected.bodyMentionsTrial,
    editDataVisible: results.d_connected.editDataButtonVisible === true,
    queryWorks: results.d_connected.queryResultVisible === true,
    gitTabWorks: results.g_gitTab?.paneVisible === true && results.g_gitTab?.hasEmptyState === true
      && results.g_gitTab?.hasOpenButton === true && results.g_gitTab?.hasInitButton === true,
    menuHasNoLicenseTraces: Array.isArray(results.h_menu?.topLevel)
      && results.h_menu.totalItems > 0
      && results.h_menu.mentionsLicense.length === 0
      && results.h_menu.mentionsUpgrade.length === 0
      && results.h_menu.mentionsTrial.length === 0,
    backupTabUnlocked: results.i_premium?.backupTabClicked === true
      && results.i_premium?.backupUpgradePanel === 0,
  };

  console.log(JSON.stringify(results, null, 2));

  // CI gate: exit non-zero when any verdict is false (the catch above already
  // handles thrown errors). f_plugins is intentionally not part of the verdict:
  // TEST_MODE pins appVersion to 0.0.0, so version-gated plugins never load in
  // headless runs (pre-existing upstream behavior, identical in all editions).
  const failedVerdicts = Object.entries(results.e_verdict).filter(([, ok]) => ok !== true);
  if (failedVerdicts.length) {
    console.error('FAILED VERDICTS:', failedVerdicts.map(([name]) => name).join(', '));
    process.exitCode = 1;
  }
} catch (err) {
  await shot('99-failure').catch(() => {});
  console.error('FAILED:', err.message);
  console.log(JSON.stringify(results, null, 2));
  process.exitCode = 1;
} finally {
  await app.close().catch(() => {});
}