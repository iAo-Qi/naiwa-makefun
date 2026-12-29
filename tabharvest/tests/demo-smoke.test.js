/* Zero-dependency demo-mode smoke test for popup UI: node tests/demo-smoke.test.js
 * Minimal DOM stub (no browser / jsdom needed) to verify popup.html + popup.js in demo mode. */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const extDir = path.join(__dirname, '..', 'extension');

function matches(el, sel) {
  if (sel.startsWith('[') && sel.endsWith(']')) {
    const body = sel.slice(1, -1);
    const eq = body.indexOf('=');
    if (eq !== -1) {
      const key = body.slice(0, eq);
      const val = body.slice(eq + 1).replace(/^"|"$/g, '');
      return el.getAttribute(key) === val;
    }
    return el.getAttribute(body) !== null;
  }
  if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
  return el.tagName === sel;
}

function makeEl(tag, attrs = {}) {
  const el = {
    tagName: tag, attrs: { ...attrs }, children: [], parent: null,
    _text: '', _listeners: {}, hidden: false, value: '', style: {}, dataset: {}, _isFragment: false,
    classList: {
      _s: new Set(),
      add(...cs) { cs.forEach(c => this._s.add(c)); },
      remove(...cs) { cs.forEach(c => this._s.delete(c)); },
      toggle(c, on) { if (on === undefined) on = !this._s.has(c); on ? this._s.add(c) : this._s.delete(c); },
      contains(c) { return this._s.has(c); }
    },
    get textContent() { return this._text + this.children.map(c => c.textContent).join(''); },
    set textContent(v) { this._text = String(v); },
    get firstElementChild() { return this.children[0] || null; },
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(v);
      if (k === 'class') this.classList._s = new Set(String(v).split(/\s+/).filter(Boolean));
    },
    getAttribute(k) { return this.attrs[k] ?? null; },
    appendChild(c) { c.parent = this; this.children.push(c); return c; },
    replaceChildren(...nodes) {
      this.children = [];
      for (const n of nodes) {
        if (!n) continue;
        if (n._isFragment) { for (const c of n.children) { c.parent = this; this.children.push(c); } }
        else { n.parent = this; this.children.push(n); }
      }
    },
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); },
    addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); },
    dispatch(type, target = this) {
      let cur = target;
      const ev = { target, stopPropagation() {} };
      while (cur) {
        for (const fn of (cur._listeners[type] || [])) fn.call(cur, ev);
        cur = cur.parent;
      }
    },
    closest(sel) { let cur = this; while (cur) { if (matches(cur, sel)) return cur; cur = cur.parent; } return null; },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => { for (const c of node.children) { if (matches(c, sel)) out.push(c); walk(c); } };
      walk(this);
      return out;
    },
    cloneNode() {
      const copy = makeEl(this.tagName, this.attrs);
      copy._text = this._text;
      copy.value = this.value;
      copy.classList._s = new Set(this.classList._s);
      for (const c of this.children) copy.appendChild(c.cloneNode());
      return copy;
    },
    set title(v) { this.setAttribute('title', v); },
    get title() { return this.getAttribute('title'); },
    set className(v) { this.setAttribute('class', v); },
    get className() { return this.getAttribute('class') || ''; },
    focus() { if (typeof doc !== 'undefined') doc._activeElement = this; },
    blur() { if (typeof doc !== 'undefined' && doc._activeElement === this) doc._activeElement = null; }
  };
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

const html = fs.readFileSync(path.join(extDir, 'popup.html'), 'utf8');
const registry = new Map();
const all = [];
for (const m of html.matchAll(/<(button|input|textarea|div|span|h2|p|template|select|option)\b([^>]*)>/g)) {
  const attrs = {};
  for (const a of m[2].matchAll(/([a-zA-Z0-9-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
  if (attrs.id || attrs['data-i18n'] || attrs['data-i18n-placeholder'] || attrs['data-i18n-title'] || attrs.class) {
    const e = makeEl(m[1], attrs);
    all.push(e);
    if (attrs.id) registry.set(attrs.id, e);
  }
}

const doc = {
  readyState: 'complete', title: '', documentElement: makeEl('html'), body: makeEl('body'),
  _activeElement: null, _docListeners: {},
  get activeElement() { return this._activeElement; },
  getElementById: id => registry.get(id) || null,
  querySelectorAll: sel => sel === 'template' ? all.filter(e => e.tagName === 'template') : all.filter(e => matches(e, sel)),
  querySelector: sel => doc.querySelectorAll(sel)[0] || null,
  createElement: tag => makeEl(tag),
  createDocumentFragment: () => { const f = makeEl('#fragment'); f._isFragment = true; return f; },
  addEventListener(type, fn) { (this._docListeners[type] ||= []).push(fn); }
};
// R4: dispatch a keydown at document level, like a real key press.
const pressKey = (key, target = doc.body) => {
  const ev = { key, target, preventDefault() {} };
  for (const fn of (doc._docListeners.keydown || [])) fn(ev);
};
const tabRowProto = makeEl('button', { class: 'tab-row' });
for (const cls of ['tab-icon', 'tab-info', 'tab-title', 'tab-url', 'tab-badges']) {
  tabRowProto.appendChild(makeEl('span', { class: cls }));
}
registry.get('tabRowTpl').content = makeEl('#content');
registry.get('tabRowTpl').content.appendChild(tabRowProto);
const cardProto = makeEl('div', { class: 'session-card' });
const meta = makeEl('div', { class: 'session-meta' });
meta.appendChild(makeEl('div', { class: 'session-name' }));
meta.appendChild(makeEl('div', { class: 'session-sub' }));
cardProto.appendChild(meta);
const actions = makeEl('div', { class: 'session-actions' });
for (const action of ['restore', 'export', 'delete']) {
  actions.appendChild(makeEl('button', { 'data-action': action, class: 'mini-btn mini-btn--danger' }));
}
cardProto.appendChild(actions);
registry.get('sessionCardTpl').content = makeEl('#content');
registry.get('sessionCardTpl').content.appendChild(cardProto);
const rankRowProto = makeEl('div', { class: 'rank-row' });
const rankBar = makeEl('span', { class: 'rank-bar' });
rankBar.appendChild(makeEl('span', { class: 'rank-fill' }));
rankRowProto.appendChild(makeEl('span', { class: 'rank-label' }));
rankRowProto.appendChild(rankBar);
rankRowProto.appendChild(makeEl('span', { class: 'rank-count' }));
registry.get('rankRowTpl').content = makeEl('#content');
registry.get('rankRowTpl').content.appendChild(rankRowProto);

let copied = '';
const downloads = [];
global.window = global;
global.document = doc;
Object.defineProperty(global, 'navigator', {
  value: { clipboard: { writeText: async v => { copied = v; } } },
  configurable: true
});
global.Blob = class { constructor(parts, opts) { this.parts = parts; this.opts = opts; } };
// R5: popup coalesces renders through requestAnimationFrame; stub it as immediate.
global.requestAnimationFrame = (fn) => fn();
global.URL.createObjectURL = () => 'blob:stub';
global.URL.revokeObjectURL = () => {};
const realCreate = doc.createElement;
doc.createElement = tag => {
  const e = realCreate(tag);
  if (tag === 'a') e.click = () => downloads.push(e.download);
  return e;
};
global.TabHarvestLib = require(path.join(extDir, 'lib.js'));
require(path.join(extDir, 'i18n.js')); // UMD attaches TabHarvestI18n to globalThis
require(path.join(extDir, 'popup.js'));

const $ = id => doc.getElementById(id);

setTimeout(() => {
  assert.equal($('statTabs').textContent, '6');
  assert.equal($('statDuplicates').textContent, '3');
  assert.equal($('statWindows').textContent, '1');
  assert.equal($('demoBadge').hidden, false);
  assert.equal($('langBtn').textContent, 'EN');
  assert.equal($('pinnedNote').hidden, false);
  assert.equal($('tabsCount').textContent, '标签 6 个');

  $('closeDupsBtn').dispatch('click');
  assert.equal($('closeDupsBtn').textContent, '确认关闭 2 个？');
  assert.equal($('closeDupsBtn').classList.contains('is-armed'), true);
  $('closeDupsBtn').dispatch('click');
  assert.equal($('toast').textContent, '演示模式下不执行此操作');

  $('langBtn').dispatch('click');
  assert.equal($('langBtn').textContent, '中文');
  assert.equal($('demoBadge').textContent, 'Demo Mode');
  assert.equal($('tabsCount').textContent, 'Tabs: 6');
  assert.match($('tabList').children[0].textContent, /MV3 Extension Docs/);

  $('copyMdBtn').dispatch('click');
  setTimeout(() => {
    assert.ok(copied.includes('- [MV3 Extension Docs \\[Official\\]]('));
    assert.equal(copied.split('\n').length, 6);
    $('exportMdBtn').dispatch('click');
    assert.match(downloads[0], /^tabharvest-\d{8}-\d{4}\.md$/);
    $('saveSessionBtn').dispatch('click');
    assert.equal($('sessionsCount').textContent, 'Sessions: 2');

    doc.querySelectorAll('.scope-btn')[1].dispatch('click');
    setTimeout(() => {
      assert.equal($('statTabs').textContent, '10');
      assert.equal($('statWindows').textContent, '2');
      assert.equal($('tabsCount').textContent, 'Tabs: 10');
      assert.equal($('tabList').children.filter(c => c.classList.contains('window-group')).length, 2);
      $('searchInput').value = 'markdown';
      $('searchInput').dispatch('input');
      assert.equal($('tabsCount').textContent, 'Tabs: 2');

      // R3: session search filter
      $('sessionSearchInput').value = 'zzz';
      $('sessionSearchInput').dispatch('input');
      assert.equal($('sessionsCount').textContent, 'Sessions: 0');
      $('sessionSearchInput').value = 'sample';
      $('sessionSearchInput').dispatch('input');
      assert.equal($('sessionsCount').textContent, 'Sessions: 1');
      $('sessionSearchInput').value = '';
      $('sessionSearchInput').dispatch('input');
      assert.equal($('sessionsCount').textContent, 'Sessions: 2');

      // R3: group-by-domain toggle (back to all 10 tabs first)
      $('searchInput').value = '';
      $('searchInput').dispatch('input');
      assert.equal($('tabsCount').textContent, 'Tabs: 10');
      $('groupByDomainBtn').dispatch('click');
      assert.equal($('groupByDomainBtn').classList.contains('is-active'), true);
      assert.equal($('tabList').children.filter(c => c.classList.contains('window-group')).length, 6);
      $('groupByDomainBtn').dispatch('click');
      assert.equal($('groupByDomainBtn').classList.contains('is-active'), false);
      assert.equal($('tabList').children.filter(c => c.classList.contains('window-group')).length, 2);

      // R3: export in json and txt formats
      $('exportFormatSelect').value = 'json';
      $('exportMdBtn').dispatch('click');
      $('exportFormatSelect').value = 'txt';
      $('exportMdBtn').dispatch('click');
      assert.match(downloads[1], /^tabharvest-\d{8}-\d{4}\.json$/);
      assert.match(downloads[2], /^tabharvest-\d{8}-\d{4}\.txt$/);

      const firstCard = $('sessionList').children[0];
      firstCard.querySelector('[data-action="restore"]').dispatch('click');
      assert.equal($('toast').textContent, 'Not available in demo mode');
      firstCard.querySelector('[data-action="delete"]').dispatch('click');
      assert.equal($('sessionList').children[0].querySelector('[data-action="delete"]').textContent, 'Delete?');
      $('sessionList').children[0].querySelector('[data-action="delete"]').dispatch('click');
      assert.equal($('sessionsCount').textContent, 'Sessions: 1');

      // R4: ARIA states — pressed toggles, row labels, kbd hint
      const scopeBtns = doc.querySelectorAll('.scope-btn');
      assert.equal(scopeBtns[0].getAttribute('aria-pressed'), 'false');
      assert.equal(scopeBtns[1].getAttribute('aria-pressed'), 'true');
      scopeBtns[0].dispatch('click');
      setTimeout(() => {
        assert.equal(scopeBtns[0].getAttribute('aria-pressed'), 'true');
        assert.equal($('groupByDomainBtn').getAttribute('aria-pressed'), 'false');
        $('groupByDomainBtn').dispatch('click');
        assert.equal($('groupByDomainBtn').getAttribute('aria-pressed'), 'true');
        $('groupByDomainBtn').dispatch('click');

        const row = $('tabList').children.filter(c => c.classList.contains('tab-row'))[0];
        assert.ok(row.getAttribute('aria-label').includes('MV3 Extension Docs'));
        assert.ok(row.getAttribute('aria-label').includes('developer.chrome.com'));
        assert.equal($('kbdHint').textContent.includes('Esc'), true);
        assert.equal($('sessionList').children[0].getAttribute('role'), 'listitem');

        // R4: keyboard — / focuses search, arrows move row focus
        pressKey('/', doc.body);
        assert.equal(doc.activeElement, $('searchInput'));
        pressKey('ArrowDown', $('searchInput'));
        const rows = $('tabList').children.filter(c => c.classList.contains('tab-row'));
        assert.equal(doc.activeElement, rows[0]);
        pressKey('ArrowDown', rows[0]);
        assert.equal(doc.activeElement, rows[1]);
        pressKey('ArrowUp', rows[1]);
        assert.equal(doc.activeElement, rows[0]);
        pressKey('End', rows[0]);
        assert.equal(doc.activeElement, rows[rows.length - 1]);
        pressKey('Home', doc.activeElement);
        assert.equal(doc.activeElement, rows[0]);

        // R4: keyboard — Escape disarms the close-duplicates confirmation
        $('closeDupsBtn').dispatch('click');
        assert.equal($('closeDupsBtn').classList.contains('is-armed'), true);
        pressKey('Escape', $('closeDupsBtn'));
        assert.equal($('closeDupsBtn').classList.contains('is-armed'), false);
        assert.equal($('toast').textContent, 'Confirmation cancelled');

        // R4: keyboard — Escape clears the tab search
        $('searchInput').value = 'markdown';
        $('searchInput').dispatch('input');
        assert.equal($('tabsCount').textContent, 'Tabs: 2');
        pressKey('Escape', $('searchInput'));
        assert.equal($('searchInput').value, '');
        assert.equal($('tabsCount').textContent, 'Tabs: 6');

        // R8: settings — include-pinned toggle removes the pinned dup from copy
        assert.equal($('includePinnedBtn').getAttribute('aria-pressed'), 'true');
        $('includePinnedBtn').dispatch('click');
        assert.equal($('includePinnedBtn').getAttribute('aria-pressed'), 'false');
        $('copyMdBtn').dispatch('click');
        setTimeout(() => {
          assert.equal(copied.split('\n').length, 5); // 6 tabs minus the pinned dup

          // R8: settings — dedup by URL keeps the first of each duplicate group
          $('dedupSelect').value = 'url';
          $('dedupSelect').dispatch('change');
          $('copyMdBtn').dispatch('click');
          setTimeout(() => {
            assert.equal(copied.split('\n').length, 3);

            // R8: restore defaults for a clean end state
            $('dedupSelect').value = 'all';
            $('dedupSelect').dispatch('change');
            $('includePinnedBtn').dispatch('click');
            assert.equal($('includePinnedBtn').getAttribute('aria-pressed'), 'true');

            // R10: theme — manual light/dark overrides <html data-theme>, auto clears it
            assert.equal($('themeSelect').value, 'auto');
            assert.equal(doc.documentElement.getAttribute('data-theme'), '');
            $('themeSelect').value = 'dark';
            $('themeSelect').dispatch('change');
            assert.equal(doc.documentElement.getAttribute('data-theme'), 'dark');
            $('themeSelect').value = 'light';
            $('themeSelect').dispatch('change');
            assert.equal(doc.documentElement.getAttribute('data-theme'), 'light');
            $('themeSelect').value = 'auto';
            $('themeSelect').dispatch('change');
            assert.equal(doc.documentElement.getAttribute('data-theme'), '');
            assert.equal($('themeSelect').value, 'auto');

            // R11: import — toggle panel, paste Markdown, import as a session
            assert.equal($('importPanel').hidden, true);
            assert.equal($('importToggleBtn').getAttribute('aria-expanded'), 'false');
            $('importToggleBtn').dispatch('click');
            assert.equal($('importPanel').hidden, false);
            assert.equal($('importToggleBtn').getAttribute('aria-expanded'), 'true');
            $('importText').value = 'garbage line';
            $('importBtn').dispatch('click');
            assert.equal($('toast').textContent, 'Unrecognized content: paste a "- [title](url)" link list or TabHarvest-exported JSON');
            assert.equal($('sessionsCount').textContent, 'Sessions: 1');
            $('importText').value = '';
            $('importBtn').dispatch('click');
            assert.equal($('toast').textContent, 'Nothing to import: paste Markdown or JSON first');
            $('importText').value = '- [Doc A](https://a.com/)\n- [Doc B](https://b.com/)';
            $('importBtn').dispatch('click');
            assert.equal($('sessionsCount').textContent, 'Sessions: 2');
            assert.match($('sessionList').children[0].querySelector('.session-name').textContent, /^Imported session /);
            assert.equal($('importPanel').hidden, true, 'panel closes after a successful import');
            assert.equal($('importText').value, '');
            assert.equal($('toast').textContent, 'Imported 1 sessions (2 tabs)');
            // Imported JSON sessions parse too
            $('importToggleBtn').dispatch('click');
            $('importText').value = JSON.stringify({ app: 'TabHarvest', sections: [{ heading: 'W', tabs: [{ title: 'J', url: 'https://j.com/' }] }] });
            $('importBtn').dispatch('click');
            assert.equal($('sessionsCount').textContent, 'Sessions: 3');
            assert.equal($('toast').textContent, 'Imported 1 sessions (1 tabs)');

            // R12: insights — duplicate rate reflects the current scope (3 dups / 6 tabs)
            assert.equal($('dupRateNum').textContent, '50%');
            assert.equal($('dupRateNum').classList.contains('has-dups'), true);
            assert.equal($('dupRateFill').style.width, '50%');
            // R12: domain ranking — 6 current-window tabs over 3 domains, ties share full bars
            const domRows = $('domainChart').querySelectorAll('.rank-row');
            assert.equal(domRows.length, 3);
            assert.equal(domRows[0].querySelector('.rank-label').textContent, 'developer.chrome.com');
            assert.equal(domRows[0].querySelector('.rank-count').textContent, '2');
            assert.equal(domRows[0].querySelector('.rank-fill').style.width, '100%');
            assert.equal(domRows[2].querySelector('.rank-label').textContent, 'markdownguide.org');
            // R12: session chart — 3 saved sessions (3/2/1 tabs), imported ones included
            const sesRows = $('sessionChart').querySelectorAll('.rank-row');
            assert.equal(sesRows.length, 3, 'insights re-rendered after the R11 imports');
            assert.equal(sesRows[0].querySelector('.rank-label').textContent, 'Sample: Reading list');
            assert.equal(sesRows[0].querySelector('.rank-count').textContent, '3');
            assert.equal(sesRows[0].querySelector('.rank-fill').style.width, '100%');
            assert.equal(sesRows[1].querySelector('.rank-fill').style.width, '67%');
            assert.equal(sesRows[2].querySelector('.rank-fill').style.width, '33%');
            // R12: deleting a session updates the chart
            $('sessionList').children[0].querySelector('[data-action="delete"]').dispatch('click');
            $('sessionList').children[0].querySelector('[data-action="delete"]').dispatch('click');
            assert.equal($('sessionChart').querySelectorAll('.rank-row').length, 2);
            assert.equal($('sessionChart').querySelectorAll('.rank-row')[0].querySelector('.rank-count').textContent, '3');

            console.log('PASS  demo mode smoke test (stats, confirm, i18n, copy, export md/json/txt, scope, search, session search, group by domain, sessions, a11y aria states, keyboard shortcuts, settings include-pinned + dedup, theme auto/light/dark, session import md/json + validation, insights dup rate + domain/session charts)');
          }, 10);
        }, 10);
      }, 10);
    }, 10);
  }, 10);
}, 10);
