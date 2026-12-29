/* Zero-dependency accessibility static checks: node tests/a11y.test.js
 * Validates ARIA markup, keyboard shortcuts, high-contrast CSS and i18n key parity. */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const extDir = path.join(__dirname, '..', 'extension');
const html = fs.readFileSync(path.join(extDir, 'popup.html'), 'utf8');
const css = fs.readFileSync(path.join(extDir, 'popup.css'), 'utf8');
const js = fs.readFileSync(path.join(extDir, 'popup.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('PASS  ' + name);
  } catch (err) {
    failed += 1;
    console.error('FAIL  ' + name + '\n      ' + err.message);
  }
}

test('manifest: version 1.9.0, popup command shortcut, unchanged permissions', () => {
  assert.equal(manifest.version, '1.9.0');
  assert.deepEqual(manifest.permissions, ['tabs', 'storage']);
  assert.equal(manifest.commands._execute_action.suggested_key.default, 'Alt+Shift+T');
  assert.ok(manifest.commands._execute_action.suggested_key.mac);
  assert.equal(manifest.commands._execute_action.description.length > 0, true);
});

test('popup.html: live regions and group roles', () => {
  assert.match(html, /id="toast"[^>]*role="status"/);
  assert.match(html, /id="toast"[^>]*aria-live="polite"/);
  assert.match(html, /id="pinnedNote"[^>]*role="status"/);
  assert.match(html, /class="scope-switch"[^>]*role="group"/);
  assert.match(html, /id="sessionList"[^>]*role="list"/);
});

test('popup.html: labelled controls and shortcut hints', () => {
  // Every interactive control carries an aria-label (static or i18n-driven)
  for (const id of ['searchInput', 'sessionSearchInput', 'sessionName', 'importText', 'exportFormatSelect', 'dedupSelect', 'themeSelect', 'tabList', 'sessionList']) {
    const tag = html.match(new RegExp('id="' + id + '"[^>]*>'))[0];
    assert.match(tag, /data-i18n-aria=/, id + ' needs data-i18n-aria');
  }
  assert.match(html, /aria-keyshortcuts="\/"/);
  assert.match(html, /aria-pressed="true"/); // scope current (default state)
  assert.match(html, /aria-pressed="false"/); // scope all
  assert.match(html, /id="groupByDomainBtn"[^>]*aria-pressed="false"/);
  assert.match(html, /id="includePinnedBtn"[^>]*aria-pressed="true"/); // include pinned (default state)
  // R11: import toggle exposes expanded state and owns the paste panel
  assert.match(html, /id="importToggleBtn"[^>]*aria-expanded="false"/);
  assert.match(html, /id="importToggleBtn"[^>]*aria-controls="importPanel"/);
  assert.match(html, /id="importPanel"[^>]*hidden/);
  assert.match(html, /id="kbdHint"[^>]*data-i18n="kbdHint"/);
  // R10: theme select with the three options
  const themeSel = html.match(/id="themeSelect"[\s\S]*?<\/select>/)[0];
  for (const v of ['auto', 'light', 'dark']) assert.match(themeSel, new RegExp('value="' + v + '"'));
  // R12: insights panel — labelled section, chart containers and row template
  assert.match(html, /class="insights"[^>]*data-i18n-aria="insightsAriaLabel"/);
  assert.match(html, /id="dupRateNum"/);
  assert.match(html, /id="dupRateFill"/);
  assert.match(html, /id="domainChart"/);
  assert.match(html, /id="sessionChart"/);
  const rankTpl = html.match(/id="rankRowTpl"[\s\S]*?<\/template>/)[0];
  for (const cls of ['rank-row', 'rank-label', 'rank-bar', 'rank-fill', 'rank-count']) {
    assert.match(rankTpl, new RegExp('class="' + cls), 'rankRowTpl needs .' + cls);
  }
});

test('popup.css: prefers-contrast and forced-colors support', () => {
  assert.match(css, /@media \(prefers-contrast: more\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  const fc = css.slice(css.indexOf('@media (forced-colors: active)'));
  assert.match(fc, /ButtonBorder/); // visible borders for controls
  assert.match(fc, /forced-color-adjust/);
});

test('popup.css: theme model — system default plus manual light/dark overrides', () => {
  // Dark palette applies via the OS media query unless light is forced...
  assert.match(css, /@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)/);
  // ...or forced explicitly.
  assert.match(css, /:root\[data-theme="dark"\]/);
  // High-contrast block keeps both paths too.
  assert.match(css, /@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{[\s\S]*?\}\s*\}\s*:root\[data-theme="dark"\]\s*\{/);
});

test('popup.js: keyboard handler, focus management and aria writes', () => {
  assert.match(js, /addEventListener\('keydown', onKeydown\)/);
  for (const key of ["'/'", "'Escape'", "'ArrowDown'", "'ArrowUp'", "'Home'", "'End'"]) {
    assert.ok(js.includes('key === ' + key), 'handles ' + key);
  }
  assert.match(js, /\.focus\(\)/); // focus search
  assert.match(js, /setAttribute\('aria-pressed'/);
  assert.match(js, /setAttribute\('aria-label'/);
  // R10: theme applies to <html data-theme> and persists on change
  assert.match(js, /applyTheme/);
  assert.match(js, /setAttribute\('data-theme'/);
});

test('i18n: zh/en key parity and every referenced key exists in both languages', () => {
  global.window = global;
  require(path.join(extDir, 'i18n.js')); // UMD side effect: attaches to globalThis
  const dict = global.TabHarvestI18n;
  const zh = Object.keys(dict.zh).sort();
  const en = Object.keys(dict.en).sort();
  assert.deepEqual(en, zh, 'zh/en key mismatch');

  const refs = new Set();
  for (const m of html.matchAll(/data-i18n(?:-placeholder|-title|-aria)?="([^"]+)"/g)) refs.add(m[1]);
  for (const m of js.matchAll(/\bt\('([A-Za-z]\w+)'/g)) refs.add(m[1]);
  refs.add('windowHeading'); // dynamic: t(headingKey, ...)
  refs.add('sampleWindowHeading');
  const missing = [...refs].filter(k => !(k in dict.zh));
  assert.deepEqual(missing, [], 'missing referenced keys');
});

console.log(`${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
