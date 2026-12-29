/* TabHarvest popup controller. Uses TabHarvestLib and TabHarvestI18n. */
(function () {
  'use strict';

  var MAX_SESSIONS = 50;
  var lib = window.TabHarvestLib;
  var dict = window.TabHarvestI18n;

  var state = {
    demo: false,
    lang: 'zh',
    scope: 'current',
    query: '',
    sessionQuery: '',
    groupByDomain: false,
    includePinned: true,
    dedup: 'all',
    theme: 'auto',
    tabs: [],
    sessions: [],
    demoCurrentWindowId: null,
    dupInfo: null,
    closeArmed: false,
    deleteArmedId: null,
    armTimer: null,
    toastTimer: null,
    sessionNameEdited: false,
    saving: false,
    importOpen: false
  };

  var el = {};

  /* --- i18n & chrome API helpers --- */

  /* Look up a string in the current language, falling back to zh, then the key. */
  function t(key, params) {
    var d = dict[state.lang] || dict.zh;
    var str = d[key] != null ? d[key] : (dict.zh[key] != null ? dict.zh[key] : key);
    if (params) {
      str = String(str).replace(/\{(\w+)\}/g, function (_, k) {
        return params[k] != null ? String(params[k]) : '';
      });
    }
    return str;
  }

  function hasChromeApi() {
    return typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.query &&
      chrome.storage && chrome.storage.local;
  }

  /* Wrap a callback-style chrome.* call into a Promise, surfacing lastError. */
  function callApi(fn) {
    var args = Array.prototype.slice.call(arguments, 1);
    return new Promise(function (resolve, reject) {
      try {
        fn.apply(null, args.concat([function (result) {
          var lastErr = (typeof chrome !== 'undefined' && chrome.runtime) ? chrome.runtime.lastError : null;
          if (lastErr) reject(new Error(lastErr.message));
          else resolve(result);
        }]));
      } catch (err) {
        reject(err);
      }
    });
  }

  function getSetting(key, fallback) {
    return callApi(chrome.storage.local.get, key).then(function (obj) {
      return obj && obj[key] != null ? obj[key] : fallback;
    });
  }

  function setSetting(key, value) {
    var payload = {};
    payload[key] = value;
    return callApi(chrome.storage.local.set, payload);
  }

  /* --- date / id helpers --- */

  function pad(n) { return String(n).padStart(2, '0'); }

  function safeDate(value) {
    var d = value instanceof Date ? value : new Date(value);
    return isNaN(d.getTime()) ? new Date() : d;
  }

  function formatDateTime(value) {
    var d = safeDate(value);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function fileStamp(d) {
    var date = safeDate(d);
    return String(date.getFullYear()) + pad(date.getMonth() + 1) + pad(date.getDate()) +
      '-' + pad(date.getHours()) + pad(date.getMinutes());
  }

  function defaultSessionName() {
    return t('defaultSessionName', { time: formatDateTime(new Date()) });
  }

  function makeId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 's-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  }

  function composeToast() {
    var parts = [];
    for (var i = 0; i < arguments.length; i++) {
      if (arguments[i]) parts.push(arguments[i]);
    }
    return parts.join(' · ');
  }

  function showToast(message) {
    el.toast.textContent = message;
    el.toast.classList.add('is-visible');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      el.toast.classList.remove('is-visible');
    }, 3200);
  }

  function applyI18nTo(root) {
    var nodes = root.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].textContent = t(nodes[i].getAttribute('data-i18n'));
    }
    var placeholders = root.querySelectorAll('[data-i18n-placeholder]');
    for (var j = 0; j < placeholders.length; j++) {
      placeholders[j].setAttribute('placeholder', t(placeholders[j].getAttribute('data-i18n-placeholder')));
    }
    var titles = root.querySelectorAll('[data-i18n-title]');
    for (var k = 0; k < titles.length; k++) {
      titles[k].setAttribute('title', t(titles[k].getAttribute('data-i18n-title')));
    }
    var arias = root.querySelectorAll('[data-i18n-aria]');
    for (var m = 0; m < arias.length; m++) {
      arias[m].setAttribute('aria-label', t(arias[m].getAttribute('data-i18n-aria')));
    }
  }

  function applyI18n() {
    document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en';
    document.title = t('appTitle');
    applyI18nTo(document);
    var templates = document.querySelectorAll('template');
    for (var i = 0; i < templates.length; i++) {
      applyI18nTo(templates[i].content);
    }
    if (!state.sessionNameEdited) el.sessionName.value = defaultSessionName();
  }

  /* Apply the theme to <html data-theme>: "auto" clears the attribute so the
   * CSS media query follows the OS, "light"/"dark" force a palette. */
  function applyTheme() {
    var value = state.theme === 'light' || state.theme === 'dark' ? state.theme : '';
    document.documentElement.setAttribute('data-theme', value);
    el.themeSelect.value = state.theme === 'light' || state.theme === 'dark' ? state.theme : 'auto';
  }

  /* --- demo mode data --- */

  function buildDemoTabs() {
    var samples = t('demoTabs');
    return samples.map(function (item, index) {
      return {
        id: 1001 + index,
        title: item.title,
        url: item.url,
        windowId: item.windowId,
        pinned: !!item.pinned
      };
    });
  }

  function buildDemoSessions() {
    var samples = buildDemoTabs().slice(0, 3);
    return [{
      id: 'demo-session-1',
      name: t('demoSessionName'),
      createdAt: '2026-12-28T09:30:00.000Z',
      tabs: samples.map(function (tab) {
        return { title: tab.title, url: tab.url };
      })
    }];
  }

  /* --- data refresh & persistence --- */

  function refreshTabs() {
    if (state.demo) return Promise.resolve();
    var query = state.scope === 'current' ? { currentWindow: true } : {};
    return callApi(chrome.tabs.query, query).then(function (tabs) {
      state.tabs = Array.isArray(tabs) ? tabs : [];
    });
  }

  function refreshSessions() {
    if (state.demo) return Promise.resolve();
    return callApi(chrome.storage.local.get, 'sessions').then(function (obj) {
      state.sessions = lib.validateSessions(obj && obj.sessions);
    });
  }

  function persistSessions() {
    return callApi(chrome.storage.local.set, { sessions: state.sessions });
  }

  /* --- filtering & grouping --- */

  function getScopeTabs() {
    if (state.demo && state.scope === 'current') {
      return state.tabs.filter(function (tab) { return tab.windowId === state.demoCurrentWindowId; });
    }
    return state.tabs;
  }

  /* Case-insensitive substring match used by both list filters. */
  function containsQuery(q, value) {
    return String(value || '').toLowerCase().indexOf(q) !== -1;
  }

  function getFilteredTabs() {
    var q = state.query.trim().toLowerCase();
    return getScopeTabs().filter(function (tab) {
      if (!q) return true;
      return containsQuery(q, tab.title) || containsQuery(q, tab.url);
    });
  }

  function getFilteredSessions() {
    var q = state.sessionQuery.trim().toLowerCase();
    if (!q) return state.sessions;
    return state.sessions.filter(function (session) {
      if (containsQuery(q, session.name)) return true;
      var tabs = Array.isArray(session.tabs) ? session.tabs : [];
      return tabs.some(function (tab) {
        return containsQuery(q, tab.title) || containsQuery(q, tab.url);
      });
    });
  }

  function currentGroupMode() {
    return state.groupByDomain ? 'domain' : (state.scope === 'all' ? 'window' : 'none');
  }

  function buildSections(tabs, mode) {
    if (mode === 'none') return [{ heading: '', tabs: tabs }];
    if (mode === 'domain') {
      var byDomain = new Map();
      tabs.forEach(function (tab) {
        var d = lib.extractDomain(tab.url);
        var key = d || '__other__';
        if (!byDomain.has(key)) byDomain.set(key, []);
        byDomain.get(key).push(tab);
      });
      var keys = Array.from(byDomain.keys()).sort(function (a, b) {
        if (a === '__other__') return 1;
        if (b === '__other__') return -1;
        return a.localeCompare(b);
      });
      return keys.map(function (key) {
        return { heading: key === '__other__' ? t('domainOther') : key, tabs: byDomain.get(key) };
      });
    }
    var byWindow = new Map();
    tabs.forEach(function (tab) {
      var key = tab.windowId == null ? 0 : tab.windowId;
      if (!byWindow.has(key)) byWindow.set(key, []);
      byWindow.get(key).push(tab);
    });
    var headingKey = state.demo ? 'sampleWindowHeading' : 'windowHeading';
    var index = 0;
    return Array.from(byWindow.values()).map(function (group) {
      index += 1;
      return { heading: t(headingKey, { n: index }), tabs: group };
    });
  }

  /* --- rendering --- */

  function renderStats() {
    var tabs = getScopeTabs();
    var dup = lib.findDuplicates(tabs);
    state.dupInfo = dup;
    el.statTabs.textContent = String(tabs.length);
    el.statDuplicates.textContent = String(dup.duplicateCount);
    var windows = new Set(tabs.map(function (tab) { return tab.windowId; }));
    el.statWindows.textContent = String(windows.size);
    if (dup.pinnedKeptCount > 0) {
      el.pinnedNote.textContent = t('pinnedKeptNote', { n: dup.pinnedKeptCount });
      el.pinnedNote.hidden = false;
    } else {
      el.pinnedNote.hidden = true;
    }
  }

  function renderCloseButton() {
    if (state.closeArmed && state.dupInfo && state.dupInfo.closableCount > 0) {
      el.closeDupsBtn.textContent = t('btnCloseDupsConfirm', { n: state.dupInfo.closableCount });
      el.closeDupsBtn.classList.add('is-armed');
    } else {
      el.closeDupsBtn.textContent = t('btnCloseDups');
      el.closeDupsBtn.classList.remove('is-armed');
    }
  }

  function addBadge(container, variant, text) {
    var badge = document.createElement('span');
    badge.className = 'badge badge--' + variant;
    badge.textContent = text;
    container.appendChild(badge);
  }

  function buildEmptyState(text, hint) {
    var box = document.createElement('div');
    box.className = 'empty-state';
    var label = document.createElement('span');
    label.textContent = text;
    var tip = document.createElement('span');
    tip.className = 'empty-state-hint';
    tip.textContent = hint;
    box.appendChild(label);
    box.appendChild(tip);
    return box;
  }

  function renderTabs() {
    var filtered = getFilteredTabs();
    var dupIds = new Set(state.dupInfo ? state.dupInfo.duplicateIds : []);
    el.tabsCount.textContent = t('tabCountInline', { n: filtered.length });
    var tpl = document.getElementById('tabRowTpl');
    var frag = document.createDocumentFragment();

    if (!filtered.length) {
      frag.appendChild(buildEmptyState(t('noTabs'), t('noTabsHint')));
      el.tabList.replaceChildren(frag);
      return;
    }

    var sections = buildSections(filtered, currentGroupMode());
    sections.forEach(function (section) {
      if (section.heading) {
        var heading = document.createElement('div');
        heading.className = 'window-group';
        heading.textContent = section.heading;
        frag.appendChild(heading);
      }
      section.tabs.forEach(function (tab) {
        var row = tpl.content.firstElementChild.cloneNode(true);
        row.dataset.tabId = String(tab.id);
        row.setAttribute('title', t('activateTabTitle'));
        var isDup = dupIds.has(tab.id);
        if (isDup) row.classList.add('is-duplicate');
        var rowTitle = tab.title || tab.url || t('untitledTab');
        row.querySelector('.tab-title').textContent = rowTitle;
        row.querySelector('.tab-url').textContent = tab.url || '';
        var badges = row.querySelector('.tab-badges');
        var ariaParts = [t('tabRowAria', { title: rowTitle, url: tab.url || '' })];
        if (isDup) {
          addBadge(badges, 'dup', t('dupBadge'));
          ariaParts.push(t('dupBadge'));
        }
        if (tab.pinned) {
          addBadge(badges, 'pinned', t('pinnedBadge'));
          ariaParts.push(t('pinnedBadge'));
        }
        row.setAttribute('aria-label', ariaParts.join(' · '));
        frag.appendChild(row);
      });
    });
    el.tabList.replaceChildren(frag);
  }

  function renderSessions() {
    var sessions = getFilteredSessions();
    el.sessionsCount.textContent = t('sessionsCountInline', { n: sessions.length });
    var tpl = document.getElementById('sessionCardTpl');
    var frag = document.createDocumentFragment();
    if (!sessions.length) {
      if (state.sessions.length) {
        frag.appendChild(buildEmptyState(t('noSessionsMatch'), t('noSessionsMatchHint')));
      } else {
        frag.appendChild(buildEmptyState(t('noSessions'), t('noSessionsHint')));
      }
      el.sessionList.replaceChildren(frag);
      return;
    }
    sessions.forEach(function (session) {
      var card = tpl.content.firstElementChild.cloneNode(true);
      card.dataset.sessionId = String(session.id);
      card.setAttribute('role', 'listitem');
      card.querySelector('.session-name').textContent = session.name || '';
      var count = Array.isArray(session.tabs) ? session.tabs.length : 0;
      var sub = formatDateTime(session.createdAt) + ' · ' + t('sessionTabsInline', { n: count });
      card.querySelector('.session-sub').textContent = sub;
      card.setAttribute('aria-label', (session.name || '') + ' · ' + sub);
      var del = card.querySelector('[data-action="delete"]');
      if (state.deleteArmedId === session.id) {
        del.textContent = t('btnDeleteConfirm');
        del.classList.add('is-armed');
      }
      frag.appendChild(card);
    });
    el.sessionList.replaceChildren(frag);
  }

  /* Keep is-active styling and aria-pressed in sync for toggle buttons. */
  function setPressed(btn, active) {
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }

  /* --- insights panel (pure-CSS charts) --- */

  var TOP_CHART_ROWS = 5;

  function buildChartEmpty(text) {
    var box = document.createElement('div');
    box.className = 'rank-empty';
    box.textContent = text;
    return box;
  }

  /* One bar per row, widths relative to the largest count; pure CSS via width %. */
  function renderRankRows(container, rows) {
    var max = 1;
    rows.forEach(function (row) { if (row.count > max) max = row.count; });
    var tpl = document.getElementById('rankRowTpl');
    var frag = document.createDocumentFragment();
    rows.forEach(function (row) {
      var node = tpl.content.firstElementChild.cloneNode(true);
      node.querySelector('.rank-label').textContent = row.label;
      node.querySelector('.rank-fill').style.width = Math.round(row.count / max * 100) + '%';
      node.querySelector('.rank-count').textContent = String(row.count);
      frag.appendChild(node);
    });
    container.replaceChildren(frag);
  }

  function renderInsights() {
    var tabs = getScopeTabs();
    var rate = lib.duplicateRate(tabs);
    el.dupRateNum.textContent = rate + '%';
    el.dupRateNum.classList.toggle('has-dups', rate > 0);
    el.dupRateFill.style.width = Math.min(100, rate) + '%';

    var domains = lib.domainStats(tabs);
    if (tabs.length && domains.length) {
      renderRankRows(el.domainChart, domains.slice(0, TOP_CHART_ROWS).map(function (row) {
        return { label: row.domain || t('domainOther'), count: row.count };
      }));
    } else {
      el.domainChart.replaceChildren(buildChartEmpty(t('insightsEmpty')));
    }

    var sessions = lib.sessionStats(state.sessions, TOP_CHART_ROWS);
    if (sessions.length) {
      renderRankRows(el.sessionChart, sessions.map(function (row) {
        return { label: row.name || t('untitledSession'), count: row.count };
      }));
    } else {
      el.sessionChart.replaceChildren(buildChartEmpty(t('insightsNoSessions')));
    }
  }

  function render() {
    renderStats();
    renderCloseButton();
    renderTabs();
    renderSessions();
    renderInsights();
    var scopeBtns = document.querySelectorAll('.scope-btn');
    for (var i = 0; i < scopeBtns.length; i++) {
      setPressed(scopeBtns[i], scopeBtns[i].dataset.scope === state.scope);
    }
    setPressed(el.groupByDomainBtn, state.groupByDomain);
    el.demoBadge.hidden = !state.demo;
    el.demoHint.hidden = !state.demo;
  }

  /* Reset the close-duplicates arming, and optionally session-delete arming.
   * Scope switches pass false so an armed delete is not silently cancelled. */
  function disarmConfirms(includeDelete) {
    state.closeArmed = false;
    if (includeDelete) state.deleteArmedId = null;
    clearTimeout(state.armTimer);
  }

  function scheduleArmReset() {
    clearTimeout(state.armTimer);
    state.armTimer = setTimeout(function () {
      disarmConfirms(true);
      renderCloseButton();
      renderSessions();
    }, 6000);
  }

  /* --- export --- */

  var EXPORT_TYPES = {
    md: 'text/markdown;charset=utf-8',
    json: 'application/json;charset=utf-8',
    txt: 'text/plain;charset=utf-8'
  };

  function currentExportFormat() {
    var value = el.exportFormatSelect && el.exportFormatSelect.value;
    return EXPORT_TYPES[value] ? value : 'md';
  }

  function download(content, filename, format) {
    var blob = new Blob([content], { type: EXPORT_TYPES[format] || EXPORT_TYPES.md });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    showToast(t('toastExported', { name: filename }));
  }

  /* Serialize tabs in the format chosen in the export select. */
  function serializeTabs(tabs, opts) {
    var format = currentExportFormat();
    if (format === 'json') return { content: lib.toJson(tabs, opts), ext: 'json' };
    if (format === 'txt') return { content: lib.toPlainText(tabs, opts), ext: 'txt' };
    return { content: lib.toMarkdown(tabs, opts), ext: 'md' };
  }

  /* Apply the export preferences (pinned inclusion, dedup strategy) to a list. */
  function getExportTabs(tabs) {
    return lib.filterForExport(tabs, { includePinned: state.includePinned, dedup: state.dedup });
  }

  async function activateTab(tabId) {
    if (state.demo) { showToast(t('toastDemoAction')); return; }
    var tab = state.tabs.find(function (item) { return String(item.id) === String(tabId); });
    if (!tab) return;
    try {
      await callApi(chrome.tabs.update, tab.id, { active: true });
      await callApi(chrome.windows.update, tab.windowId, { focused: true });
    } catch (err) {
      showToast(t('toastActionFailed'));
    }
  }

  /* --- rendering coalescing: one rAF per frame even if inputs fire faster --- */

  var rafPending = {};

  function scheduleRender(key, fn) {
    if (rafPending[key]) return;
    rafPending[key] = true;
    requestAnimationFrame(function () {
      rafPending[key] = false;
      fn();
    });
  }

  /* Close tabs one by one if the bulk call rejects (one stale id fails the whole batch). */
  async function closeTabsByIds(ids) {
    try {
      await callApi(chrome.tabs.remove, ids);
      return ids.length;
    } catch (err) {
      var results = await Promise.all(ids.map(function (id) {
        return callApi(chrome.tabs.remove, id).then(function () { return true; }, function () { return false; });
      }));
      return results.filter(Boolean).length;
    }
  }

  async function onCloseDuplicates() {
    var info = state.dupInfo;
    if (!info || info.closableCount === 0) {
      state.closeArmed = false;
      renderCloseButton();
      showToast(t('toastNoDups'));
      return;
    }
    if (!state.closeArmed) {
      state.closeArmed = true;
      renderCloseButton();
      showToast(t('toastConfirmCloseHint'));
      scheduleArmReset();
      return;
    }
    disarmConfirms(false);
    renderCloseButton();
    if (state.demo) { showToast(t('toastDemoAction')); return; }
    var removed = await closeTabsByIds(info.closableIds);
    await refreshTabs().catch(function () {});
    render();
    if (removed > 0) {
      var msg = t('toastClosed', { n: removed });
      if (removed < info.closableCount) {
        msg = composeToast(msg, t('toastClosePartial', { total: info.closableCount }));
      }
      if (info.pinnedKeptCount > 0) {
        msg = composeToast(msg, t('toastPinnedKept', { n: info.pinnedKeptCount }));
      }
      showToast(msg);
    } else {
      showToast(t('toastActionFailed'));
    }
  }

  async function copyMarkdown() {
    var tabs = getExportTabs(getFilteredTabs());
    if (!tabs.length) { showToast(t('toastSessionEmpty')); return; }
    var md = lib.toMarkdown(tabs);
    var ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(md);
        ok = true;
      }
    } catch (err) { ok = false; }
    if (!ok) {
      try {
        var ta = document.createElement('textarea');
        ta.value = md;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch (err) { ok = false; }
    }
    showToast(ok ? t('toastCopied', { n: tabs.length }) : t('toastCopyFailed'));
  }

  function exportTabs() {
    var tabs = getExportTabs(getFilteredTabs());
    if (!tabs.length) { showToast(t('toastSessionEmpty')); return; }
    var opts = {
      title: t('exportedTitle'),
      exportedAt: t('exportTimeLabel', { time: formatDateTime(new Date()) }),
      sections: buildSections(tabs, currentGroupMode()),
      scope: state.scope
    };
    var out = serializeTabs(tabs, opts);
    download(out.content, 'tabharvest-' + fileStamp(new Date()) + '.' + out.ext, out.ext);
  }

  /* --- session import (paste Markdown / JSON) --- */

  function setImportOpen(open) {
    state.importOpen = open;
    el.importPanel.hidden = !open;
    el.importToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function buildImportedSessions(result) {
    var time = formatDateTime(new Date());
    return result.sessions.map(function (session) {
      return {
        id: makeId(),
        name: lib.sanitizeSessionName(session.name, 100) || t('importedSessionName', { time: time }),
        createdAt: session.createdAt || new Date().toISOString(),
        tabs: session.tabs
      };
    });
  }

  async function onImportSession() {
    var result = lib.parseImport(el.importText.value);
    if (!result.ok) {
      showToast(t(result.error === 'empty' ? 'toastImportEmpty' : 'toastImportInvalid'));
      return;
    }
    var imported = buildImportedSessions(result);
    var room = MAX_SESSIONS - state.sessions.length;
    if (room <= 0) {
      showToast(t('toastSessionLimit', { n: MAX_SESSIONS }));
      return;
    }
    var truncated = imported.length > room;
    if (truncated) imported = imported.slice(0, room);
    var previous = state.sessions;
    // Iterate in import order, unshifting each so the last imported lands on top
    // (matches "newest first" session ordering).
    for (var i = 0; i < imported.length; i++) state.sessions.unshift(imported[i]);
    var importedTabs = imported.reduce(function (sum, s) { return sum + s.tabs.length; }, 0);
    var message = t('toastImportOk', { n: imported.length, m: importedTabs });
    if (state.demo) {
      showToast(composeToast(message, truncated ? t('toastImportTruncated', { n: imported.length }) : ''));
    } else {
      try {
        await persistSessions();
      } catch (err) {
        state.sessions = previous;
        renderSessions();
        showToast(lib.isQuotaError(err) ? t('toastStorageQuota') : t('toastSaveFailed'));
        return;
      }
      showToast(composeToast(message, truncated ? t('toastImportTruncated', { n: imported.length }) : ''));
    }
    el.importText.value = '';
    setImportOpen(false);
    renderSessions();
    renderInsights();
  }

  async function onSaveSession() {
    if (state.saving) return;
    state.saving = true;
    try {
      var scopeTabs = getScopeTabs();
      if (!scopeTabs.length) { showToast(t('toastSessionEmpty')); return; }
      if (state.sessions.length >= MAX_SESSIONS) {
        showToast(t('toastSessionLimit', { n: MAX_SESSIONS }));
        return;
      }
      var name = lib.sanitizeSessionName(el.sessionName.value, 100) || defaultSessionName();
      var session = {
        id: makeId(),
        name: name,
        createdAt: new Date().toISOString(),
        tabs: scopeTabs.map(function (tab) {
          return { title: String(tab.title || ''), url: String(tab.url || '') };
        })
      };
      state.sessions.unshift(session);
      if (state.demo) {
        renderSessions();
        renderInsights();
        showToast(t('toastDemoSessionSaved'));
        return;
      }
      try {
        await persistSessions();
        state.sessionNameEdited = false;
        el.sessionName.value = defaultSessionName();
        renderSessions();
        renderInsights();
        showToast(t('toastSessionSaved'));
      } catch (err) {
        state.sessions.shift();
        renderSessions();
        showToast(lib.isQuotaError(err) ? t('toastStorageQuota') : t('toastSaveFailed'));
      }
    } finally {
      state.saving = false;
    }
  }

  /* --- session actions --- */

  function findSession(id) {
    return state.sessions.find(function (item) { return String(item.id) === String(id); });
  }

  async function restoreSession(id) {
    if (state.demo) { showToast(t('toastDemoAction')); return; }
    var session = findSession(id);
    if (!session) return;
    var tabs = Array.isArray(session.tabs) ? session.tabs : [];
    var urls = tabs.map(function (tab) { return tab.url; }).filter(lib.isRestorableUrl);
    var skipped = tabs.length - urls.length;
    if (!urls.length) { showToast(t('toastRestoreEmpty')); return; }
    var restored = 0;
    try {
      await callApi(chrome.windows.create, { url: urls });
      restored = urls.length;
    } catch (err) {
      // Bulk window create can fail on very large batches: open the first URL as
      // the window, then batch the rest through chrome.tabs.create.
      try {
        var win = await callApi(chrome.windows.create, { url: urls[0] });
        restored = 1;
        var rest = urls.slice(1);
        for (var i = 0; i < rest.length; i += 50) {
          var part = rest.slice(i, i + 50);
          var results = await Promise.all(part.map(function (url) {
            return callApi(chrome.tabs.create, { windowId: win.id, url: url })
              .then(function () { return true; }, function () { return false; });
          }));
          restored += results.filter(Boolean).length;
        }
      } catch (err2) { /* restored keeps whatever succeeded */ }
    }
    if (restored > 0) {
      showToast(composeToast(
        t('toastSessionRestored', { n: restored }),
        skipped > 0 ? t('toastSessionSkipped', { n: skipped }) : ''
      ));
    } else {
      showToast(t('toastActionFailed'));
    }
  }

  function exportSession(id) {
    var session = findSession(id);
    if (!session) return;
    var tabs = getExportTabs(Array.isArray(session.tabs) ? session.tabs : []);
    var opts = {
      title: t('sessionExportDocTitle', { name: session.name || '' }),
      exportedAt: t('exportTimeLabel', { time: formatDateTime(new Date()) })
    };
    var out = serializeTabs(tabs, opts);
    download(out.content, 'tabharvest-session-' + fileStamp(new Date()) + '.' + out.ext, out.ext);
  }

  async function deleteSession(id) {
    var previous = state.sessions;
    state.sessions = state.sessions.filter(function (item) { return String(item.id) !== String(id); });
    state.deleteArmedId = null;
    if (state.demo) {
      renderSessions();
      renderInsights();
      showToast(t('toastSessionDeleted'));
      return;
    }
    try {
      await persistSessions();
      renderSessions();
      renderInsights();
      showToast(t('toastSessionDeleted'));
    } catch (err) {
      state.sessions = previous;
      renderSessions();
      showToast(t('toastSaveFailed'));
    }
  }

  function onSessionAction(action, id) {
    if (action === 'restore') { restoreSession(id); return; }
    if (action === 'export') { exportSession(id); return; }
    if (action === 'delete') {
      if (state.deleteArmedId !== id) {
        state.deleteArmedId = id;
        renderSessions();
        showToast(t('toastConfirmDeleteHint'));
        scheduleArmReset();
      } else {
        clearTimeout(state.armTimer);
        deleteSession(id);
      }
    }
  }

  async function onLangSwitch() {
    state.lang = state.lang === 'zh' ? 'en' : 'zh';
    if (state.demo) {
      var freshTabs = buildDemoTabs();
      state.tabs = freshTabs;
      state.demoCurrentWindowId = freshTabs.length ? freshTabs[0].windowId : null;
      var builtDemoSession = buildDemoSessions()[0];
      state.sessions = state.sessions.map(function (session) {
        if (session.id === builtDemoSession.id) {
          return Object.assign({}, session, { name: builtDemoSession.name, tabs: builtDemoSession.tabs });
        }
        return session;
      });
    } else {
      try { await setSetting('lang', state.lang); } catch (err) { /* keep in-memory preference */ }
    }
    applyI18n();
    render();
    showToast(t('toastLangChanged'));
  }

  /* --- Accessibility: keyboard operation --- */

  function isEditableTarget(target) {
    if (!target || !target.tagName) return false;
    var tag = String(target.tagName).toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable === true;
  }

  function getTabRows() {
    return Array.prototype.slice.call(el.tabList.querySelectorAll('.tab-row'));
  }

  function moveRowFocus(rows, index) {
    if (!rows.length) return;
    var clamped = Math.min(rows.length - 1, Math.max(0, index));
    rows[clamped].focus();
  }

  /* Clear one of the two search boxes on Escape; returns false when not applicable. */
  function clearSearchOnEscape(event, input, stateKey, rerender) {
    if (event.target !== input || !state[stateKey]) return false;
    event.preventDefault();
    state[stateKey] = '';
    input.value = '';
    rerender();
    return true;
  }

  function onKeydown(event) {
    var key = event.key;
    var target = event.target;
    if (key === '/' && !isEditableTarget(target)) {
      event.preventDefault();
      el.searchInput.focus();
      return;
    }
    if (key === 'Escape') {
      if (state.closeArmed || state.deleteArmedId != null) {
        event.preventDefault();
        disarmConfirms(true);
        renderCloseButton();
        renderSessions();
        showToast(t('toastConfirmCancel'));
        return;
      }
      if (clearSearchOnEscape(event, el.searchInput, 'query', renderTabs)) return;
      if (clearSearchOnEscape(event, el.sessionSearchInput, 'sessionQuery', renderSessions)) return;
      if (isEditableTarget(target)) target.blur();
      return;
    }
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      var rows = getTabRows();
      if (!rows.length) return;
      if (isEditableTarget(target)) {
        // Hijack ArrowDown from the two search inputs only, to jump into the list.
        if (key === 'ArrowUp') return;
        if (target !== el.searchInput && target !== el.sessionSearchInput) return;
        event.preventDefault();
        moveRowFocus(rows, 0);
        return;
      }
      event.preventDefault();
      var index = rows.indexOf(target);
      moveRowFocus(rows, index === -1 ? (key === 'ArrowDown' ? 0 : rows.length - 1) : index + (key === 'ArrowDown' ? 1 : -1));
      return;
    }
    if ((key === 'Home' || key === 'End') && !isEditableTarget(target)) {
      var allRows = getTabRows();
      if (!allRows.length) return;
      event.preventDefault();
      moveRowFocus(allRows, key === 'Home' ? 0 : allRows.length - 1);
    }
  }

  function bindEvents() {
    document.getElementById('langBtn').addEventListener('click', onLangSwitch);
    el.closeDupsBtn.addEventListener('click', onCloseDuplicates);
    el.copyMdBtn.addEventListener('click', copyMarkdown);
    el.exportMdBtn.addEventListener('click', exportTabs);
    el.saveSessionBtn.addEventListener('click', onSaveSession);
    el.importToggleBtn.addEventListener('click', function () {
      setImportOpen(!state.importOpen);
    });
    el.importBtn.addEventListener('click', onImportSession);
    el.sessionName.addEventListener('input', function () {
      state.sessionNameEdited = !!el.sessionName.value.trim();
    });
    el.searchInput.addEventListener('input', function () {
      state.query = el.searchInput.value;
      scheduleRender('tabs', renderTabs);
    });
    el.sessionSearchInput.addEventListener('input', function () {
      state.sessionQuery = el.sessionSearchInput.value;
      scheduleRender('sessions', renderSessions);
    });
    el.groupByDomainBtn.addEventListener('click', function () {
      state.groupByDomain = !state.groupByDomain;
      if (!state.demo) {
        setSetting('groupByDomain', state.groupByDomain).catch(function () { /* keep in-memory */ });
      }
      renderTabs();
      setPressed(el.groupByDomainBtn, state.groupByDomain);
    });
    el.exportFormatSelect.addEventListener('change', function () {
      if (!state.demo) {
        setSetting('exportFormat', el.exportFormatSelect.value).catch(function () { /* keep in-memory */ });
      }
    });
    el.includePinnedBtn.addEventListener('click', function () {
      state.includePinned = !state.includePinned;
      setPressed(el.includePinnedBtn, state.includePinned);
      if (!state.demo) {
        setSetting('includePinned', state.includePinned).catch(function () { /* keep in-memory */ });
      }
    });
    el.dedupSelect.addEventListener('change', function () {
      state.dedup = el.dedupSelect.value === 'url' ? 'url' : 'all';
      if (!state.demo) {
        setSetting('dedup', state.dedup).catch(function () { /* keep in-memory */ });
      }
    });
    el.themeSelect.addEventListener('change', function () {
      var value = el.themeSelect.value;
      state.theme = value === 'light' || value === 'dark' ? value : 'auto';
      if (!state.demo) {
        setSetting('theme', state.theme).catch(function () { /* keep in-memory */ });
      }
      applyTheme();
    });
    var scopeBtns = document.querySelectorAll('.scope-btn');
    for (var i = 0; i < scopeBtns.length; i++) {
      scopeBtns[i].addEventListener('click', function () {
        state.scope = this.dataset.scope;
        disarmConfirms(false);
        refreshTabs().then(render, render);
      });
    }
    el.tabList.addEventListener('click', function (event) {
      var row = event.target.closest('.tab-row');
      if (row) activateTab(row.dataset.tabId);
    });
    el.sessionList.addEventListener('click', function (event) {
      var btn = event.target.closest('[data-action]');
      if (!btn) return;
      var card = btn.closest('.session-card');
      if (card) onSessionAction(btn.dataset.action, card.dataset.sessionId);
    });
    document.addEventListener('keydown', onKeydown);
  }

  /* --- init --- */

  async function init() {
    el = {
      demoBadge: document.getElementById('demoBadge'),
      demoHint: document.getElementById('demoHint'),
      statTabs: document.getElementById('statTabs'),
      statDuplicates: document.getElementById('statDuplicates'),
      statWindows: document.getElementById('statWindows'),
      pinnedNote: document.getElementById('pinnedNote'),
      searchInput: document.getElementById('searchInput'),
      sessionSearchInput: document.getElementById('sessionSearchInput'),
      groupByDomainBtn: document.getElementById('groupByDomainBtn'),
      exportFormatSelect: document.getElementById('exportFormatSelect'),
      includePinnedBtn: document.getElementById('includePinnedBtn'),
      dedupSelect: document.getElementById('dedupSelect'),
      themeSelect: document.getElementById('themeSelect'),
      closeDupsBtn: document.getElementById('closeDupsBtn'),
      copyMdBtn: document.getElementById('copyMdBtn'),
      exportMdBtn: document.getElementById('exportMdBtn'),
      tabsCount: document.getElementById('tabsCount'),
      tabList: document.getElementById('tabList'),
      sessionsCount: document.getElementById('sessionsCount'),
      sessionName: document.getElementById('sessionName'),
      saveSessionBtn: document.getElementById('saveSessionBtn'),
      importToggleBtn: document.getElementById('importToggleBtn'),
      importPanel: document.getElementById('importPanel'),
      importText: document.getElementById('importText'),
      importBtn: document.getElementById('importBtn'),
      sessionList: document.getElementById('sessionList'),
      dupRateNum: document.getElementById('dupRateNum'),
      dupRateFill: document.getElementById('dupRateFill'),
      domainChart: document.getElementById('domainChart'),
      sessionChart: document.getElementById('sessionChart'),
      toast: document.getElementById('toast')
    };
    state.demo = !hasChromeApi();
    bindEvents();
    setImportOpen(false);

    /* Settings defaults before any storage load; demo mode keeps these. */
    el.exportFormatSelect.value = 'md';
    el.dedupSelect.value = 'all';
    setPressed(el.includePinnedBtn, true);
    applyTheme();

    if (state.demo) {
      state.tabs = buildDemoTabs();
      state.demoCurrentWindowId = state.tabs.length ? state.tabs[0].windowId : null;
      state.sessions = buildDemoSessions();
      applyI18n();
      render();
      return;
    }

    try {
      var savedLang = await getSetting('lang', 'zh');
      if (savedLang === 'zh' || savedLang === 'en') state.lang = savedLang;
    } catch (err) { state.lang = 'zh'; }
    try {
      var savedGroup = await getSetting('groupByDomain', false);
      state.groupByDomain = savedGroup === true;
    } catch (err) { state.groupByDomain = false; }
    try {
      var savedSettings = await callApi(chrome.storage.local.get, ['exportFormat', 'includePinned', 'dedup', 'theme']);
      var s = savedSettings || {};
      if (EXPORT_TYPES[s.exportFormat]) el.exportFormatSelect.value = s.exportFormat;
      if (s.includePinned === false) {
        state.includePinned = false;
        setPressed(el.includePinnedBtn, false);
      }
      if (s.dedup === 'url' || s.dedup === 'all') {
        state.dedup = s.dedup;
        el.dedupSelect.value = s.dedup;
      }
      if (s.theme === 'light' || s.theme === 'dark' || s.theme === 'auto') {
        state.theme = s.theme;
      }
    } catch (err) { /* keep settings defaults */ }
    applyI18n();
    applyTheme();

    try {
      await Promise.all([refreshTabs(), refreshSessions()]);
    } catch (err) {
      // Storage unavailable (quota, corrupted, permission denied): render with what we have.
      state.tabs = Array.isArray(state.tabs) ? state.tabs : [];
      state.sessions = Array.isArray(state.sessions) ? state.sessions : [];
    }
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
