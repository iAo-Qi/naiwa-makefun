/* TabHarvest core logic — UMD (browser global + Node CommonJS). No UI strings here. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.TabHarvestLib = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var TRACKING_PREFIXES = ['utm_'];
  var TRACKING_KEYS = [
    'fbclid', 'gclid', 'dclid', 'msclkid', 'yclid', 'igshid',
    'mc_cid', 'mc_eid', '_ga', '_gl', 'spm', 'scm'
  ];

  /* Match known one-off tracking keys and any utm_* prefixed key. */
  function isTrackingKey(key) {
    var k = String(key).toLowerCase();
    for (var i = 0; i < TRACKING_PREFIXES.length; i++) {
      if (k.indexOf(TRACKING_PREFIXES[i]) === 0) return true;
    }
    return TRACKING_KEYS.indexOf(k) !== -1;
  }

  /* Canonical form for duplicate detection: strip hash and tracking params,
   * lowercase host, drop default port and trailing slashes, sort the query. */
  function normalizeUrl(input) {
    if (typeof input !== 'string') return '';
    var raw = input.trim();
    if (!raw) return '';
    var u;
    try {
      u = new URL(raw);
    } catch (err) {
      return raw.toLowerCase();
    }
    var protocol = u.protocol.toLowerCase();
    if (protocol !== 'http:' && protocol !== 'https:' && protocol !== 'ftp:') {
      return u.href.split('#')[0].toLowerCase();
    }
    var host = u.hostname.toLowerCase();
    var isDefaultPort = (protocol === 'http:' && u.port === '80') ||
      (protocol === 'https:' && u.port === '443') ||
      (protocol === 'ftp:' && u.port === '21');
    if (u.port && !isDefaultPort) host += ':' + u.port;
    var path = u.pathname.replace(/\/+$/, '');
    var pairs = [];
    u.searchParams.forEach(function (value, key) {
      if (!isTrackingKey(key)) pairs.push([key, value]);
    });
    pairs.sort(function (a, b) {
      if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
      if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1;
      return 0;
    });
    var query = pairs.map(function (p) {
      return encodeURIComponent(p[0]) + '=' + encodeURIComponent(p[1]);
    }).join('&');
    return protocol + '//' + host + path + (query ? '?' + query : '');
  }

  /* Collapse all whitespace runs to single spaces and trim the ends. */
  function collapseWs(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  /* Group tabs by normalized URL; first occurrence in each group is the keeper.
   * Pinned duplicates are reported but never marked closable. */
  function findDuplicates(tabs) {
    var list = Array.isArray(tabs) ? tabs : [];
    var byKey = new Map();
    var order = [];
    for (var i = 0; i < list.length; i++) {
      var tab = list[i] || {};
      var key = normalizeUrl(tab.url);
      if (!key) continue;
      if (!byKey.has(key)) {
        byKey.set(key, []);
        order.push(key);
      }
      byKey.get(key).push(tab);
    }
    var groups = [];
    var duplicateIds = [];
    var closableIds = [];
    var pinnedKeptIds = [];
    for (var j = 0; j < order.length; j++) {
      var bucket = byKey.get(order[j]);
      if (bucket.length < 2) continue;
      var keeper = bucket[0];
      var dups = bucket.slice(1);
      var groupClosable = [];
      var groupPinned = [];
      for (var k = 0; k < dups.length; k++) {
        var dup = dups[k];
        duplicateIds.push(dup.id);
        if (dup.pinned) {
          pinnedKeptIds.push(dup.id);
          groupPinned.push(dup.id);
        } else {
          closableIds.push(dup.id);
          groupClosable.push(dup.id);
        }
      }
      groups.push({
        key: order[j],
        keeperId: keeper.id,
        tabs: bucket,
        duplicateIds: dups.map(function (t) { return t.id; }),
        closableIds: groupClosable,
        pinnedKeptIds: groupPinned
      });
    }
    return {
      groups: groups,
      duplicateIds: duplicateIds,
      closableIds: closableIds,
      pinnedKeptIds: pinnedKeptIds,
      duplicateCount: duplicateIds.length,
      closableCount: closableIds.length,
      pinnedKeptCount: pinnedKeptIds.length
    };
  }

  /* Escape a title for use as Markdown link text: backslashes and brackets
   * get backslash-escaped, whitespace runs collapse. */
  function escapeMdTitle(title) {
    return collapseWs(
      String(title == null ? '' : title)
        .replace(/\\/g, '\\\\')
        .replace(/[\[\]]/g, '\\$&')
    );
  }

  /* Encode characters that would break a Markdown inline link target. */
  function mdLinkUrl(url) {
    return String(url == null ? '' : url)
      .replace(/\(/g, '%28')
      .replace(/\)/g, '%29')
      .replace(/ /g, '%20');
  }

  /* Collapse whitespace and cap session names so a giant paste cannot blow storage. */
  function sanitizeSessionName(name, maxLen) {
    var max = typeof maxLen === 'number' && maxLen > 0 ? Math.floor(maxLen) : 100;
    var clean = collapseWs(name);
    return clean.length > max ? clean.slice(0, max) : clean;
  }

  /* Split a list into fixed-size chunks for batched async API calls. */
  function chunk(list, size) {
    var src = Array.isArray(list) ? list : [];
    var n = typeof size === 'number' && size > 0 ? Math.floor(size) : 1;
    var out = [];
    for (var i = 0; i < src.length; i += n) out.push(src.slice(i, i + n));
    return out;
  }

  /* Recognize chrome.storage quota failures so the UI can show a specific hint. */
  function isQuotaError(err) {
    var msg = err && err.message ? String(err.message) : String(err == null ? '' : err);
    return /quota|QUOTA_BYTES|MAX_WRITE|WRITE_OPERATIONS/i.test(msg);
  }

  /* Sanitize sessions loaded from storage: drop malformed entries, coerce fields.
   * Storage may contain corrupted or hand-edited data; never trust it blindly. */
  function validateSessions(raw) {
    var list = Array.isArray(raw) ? raw : [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      var tabs = Array.isArray(item.tabs) ? item.tabs : [];
      var cleanTabs = [];
      for (var j = 0; j < tabs.length; j++) {
        var tab = tabs[j];
        if (!tab || typeof tab !== 'object' || Array.isArray(tab)) continue;
        var title = String(tab.title == null ? '' : tab.title);
        var url = String(tab.url == null ? '' : tab.url);
        if (!title && !url) continue;
        cleanTabs.push({ title: title, url: url });
      }
      out.push({
        id: String(item.id == null ? '' : item.id),
        name: String(item.name == null ? '' : item.name),
        createdAt: item.createdAt == null ? '' : String(item.createdAt),
        tabs: cleanTabs
      });
    }
    return out;
  }

  /* Shared section normalization for the three exporters: an explicit,
   * non-empty opts.sections wins; otherwise everything is one unheaded section. */
  function normalizeSections(opts, tabs) {
    if (Array.isArray(opts.sections) && opts.sections.length > 0) {
      return opts.sections;
    }
    return [{ heading: '', tabs: tabs }];
  }

  /* Render tabs as a Markdown document with optional title, timestamp and
   * section headings; each tab becomes "- [title](url)". */
  function toMarkdown(tabs, options) {
    var opts = options || {};
    var sections = normalizeSections(opts, Array.isArray(tabs) ? tabs : []);
    var lines = [];
    if (opts.title) {
      lines.push('# ' + escapeMdTitle(opts.title));
    }
    if (opts.exportedAt) {
      if (lines.length) lines.push('');
      lines.push('> ' + collapseWs(opts.exportedAt));
    }
    for (var i = 0; i < sections.length; i++) {
      var sec = sections[i];
      if (lines.length) lines.push('');
      if (sec.heading) {
        lines.push('## ' + escapeMdTitle(sec.heading));
        lines.push('');
      }
      var secTabs = Array.isArray(sec.tabs) ? sec.tabs : [];
      for (var j = 0; j < secTabs.length; j++) {
        var tab = secTabs[j] || {};
        var url = String(tab.url || '');
        var title = escapeMdTitle(tab.title || url);
        if (!title && !url) continue;
        lines.push('- [' + title + '](' + mdLinkUrl(url) + ')');
      }
    }
    return lines.join('\n');
  }

  /* Grouping key for a tab URL: web URLs → registrable-ish host (www stripped),
   * internal schemes → "scheme://host", unparseable → "" (caller decides fallback). */
  function extractDomain(url) {
    if (typeof url !== 'string' || !url.trim()) return '';
    try {
      var u = new URL(url.trim());
      var protocol = u.protocol.toLowerCase();
      if (protocol === 'http:' || protocol === 'https:' || protocol === 'ftp:') {
        return u.hostname.toLowerCase().replace(/^www\./, '');
      }
      return protocol + '//' + u.hostname.toLowerCase();
    } catch (err) {
      return '';
    }
  }

  /* Render tabs as plain text: "[heading]" lines and "title (url)" rows. */
  function toPlainText(tabs, options) {
    var opts = options || {};
    var sections = normalizeSections(opts, Array.isArray(tabs) ? tabs : []);
    var lines = [];
    if (opts.title) {
      lines.push(collapseWs(opts.title));
    }
    if (opts.exportedAt) {
      if (lines.length) lines.push('');
      lines.push(collapseWs(opts.exportedAt));
    }
    for (var i = 0; i < sections.length; i++) {
      var sec = sections[i];
      if (lines.length) lines.push('');
      if (sec.heading) lines.push('[' + String(sec.heading) + ']');
      var secTabs = Array.isArray(sec.tabs) ? sec.tabs : [];
      for (var j = 0; j < secTabs.length; j++) {
        var tab = secTabs[j] || {};
        var title = collapseWs(tab.title);
        var url = String(tab.url == null ? '' : tab.url).trim();
        if (!title && !url) continue;
        lines.push(title && url ? title + ' (' + url + ')' : (title || url));
      }
    }
    return lines.join('\n');
  }

  /* Render tabs as the structured JSON envelope (app / exportedAt / scope /
   * count / sections) with stable field coercion. */
  function toJson(tabs, options) {
    var opts = options || {};
    var sections = normalizeSections(opts, Array.isArray(tabs) ? tabs : []);
    var count = 0;
    var outSections = sections.map(function (sec) {
      var secTabs = (Array.isArray(sec.tabs) ? sec.tabs : []).map(function (tab) {
        tab = tab || {};
        return { title: String(tab.title || ''), url: String(tab.url || '') };
      });
      count += secTabs.length;
      return { heading: sec.heading == null ? '' : String(sec.heading), tabs: secTabs };
    });
    return JSON.stringify({
      app: 'TabHarvest',
      exportedAt: opts.exportedAt == null ? null : String(opts.exportedAt),
      scope: opts.scope == null ? null : String(opts.scope),
      count: count,
      sections: outSections
    }, null, 2);
  }

  /* Apply export preferences to a tab list: optionally drop pinned tabs, then
   * apply the dedup strategy ('url' keeps the first tab of each duplicate
   * group by normalized URL; any other value keeps everything). Tabs with an
   * empty/missing URL never collapse into each other. */
  function filterForExport(tabs, options) {
    var opts = options || {};
    var list = Array.isArray(tabs) ? tabs : [];
    var kept = [];
    for (var i = 0; i < list.length; i++) {
      var tab = list[i] || {};
      if (opts.includePinned === false && tab.pinned) continue;
      kept.push(tab);
    }
    if (opts.dedup !== 'url') return kept;
    var seen = new Set();
    var out = [];
    for (var j = 0; j < kept.length; j++) {
      var key = normalizeUrl(kept[j] && kept[j].url);
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      out.push(kept[j]);
    }
    return out;
  }

  /* Inverse of escapeMdTitle for import: unescape the three characters the
   * exporter escapes in Markdown link text. */
  function unescapeMdTitle(title) {
    return String(title == null ? '' : title).replace(/\\([\\[\]])/g, '$1');
  }

  /* Extract tabs from pasted Markdown: "- [title](url)" bullets (any common
   * bullet or numbered marker) and bare http(s) URL lines. Exported Markdown
   * round-trips; every other line is ignored. */
  function parseMarkdownTabs(text) {
    var lines = String(text == null ? '' : text).split(/\r?\n/);
    var linkRe = /^\s*(?:[-*+]|\d+[.)])\s+\[((?:\\.|[^\]])*)\]\(\s*([^)]*?)\s*\)\s*$/;
    var bareRe = /^\s*(https?:\/\/\S+)\s*$/;
    var tabs = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line.trim()) continue;
      var m = linkRe.exec(line);
      if (m) {
        var url = m[2].trim();
        if (!url) continue;
        tabs.push({ title: unescapeMdTitle(m[1]), url: url });
        continue;
      }
      var b = bareRe.exec(line);
      if (b) tabs.push({ title: '', url: b[1] });
    }
    return tabs;
  }

  /* Interpret already-parsed JSON import data in three accepted shapes:
   * TabHarvest export envelope ({sections:[{heading,tabs}]}), an array of
   * session objects ({name,createdAt,tabs}), or an array / single object of
   * plain tabs ({title,url}). Tabs are sanitized like validateSessions;
   * sessions with no usable tabs are dropped. */
  function parseJsonImport(data) {
    function cleanTabs(list) {
      var src = Array.isArray(list) ? list : [];
      var out = [];
      for (var i = 0; i < src.length; i++) {
        var tab = src[i];
        if (!tab || typeof tab !== 'object' || Array.isArray(tab)) continue;
        var title = String(tab.title == null ? '' : tab.title);
        var url = String(tab.url == null ? '' : tab.url).trim();
        if (!title && !url) continue;
        out.push({ title: title, url: url });
      }
      return out;
    }
    var sessions = [];
    function pushSession(name, createdAt, tabs) {
      var clean = cleanTabs(tabs);
      if (!clean.length) return;
      sessions.push({
        name: name == null ? '' : String(name),
        createdAt: createdAt == null ? '' : String(createdAt),
        tabs: clean
      });
    }

    if (Array.isArray(data)) {
      var sessionLike = 0;
      for (var i = 0; i < data.length; i++) {
        var item = data[i];
        if (item && typeof item === 'object' && !Array.isArray(item) && Array.isArray(item.tabs)) sessionLike += 1;
      }
      if (sessionLike > 0) {
        for (var j = 0; j < data.length; j++) {
          var s = data[j];
          if (s && typeof s === 'object' && !Array.isArray(s) && Array.isArray(s.tabs)) {
            pushSession(s.name, s.createdAt, s.tabs);
          }
        }
      } else {
        pushSession('', '', data);
      }
    } else if (data && typeof data === 'object') {
      if (Array.isArray(data.sections)) {
        var all = [];
        for (var k = 0; k < data.sections.length; k++) {
          var sec = data.sections[k];
          if (sec && Array.isArray(sec.tabs)) all = all.concat(sec.tabs);
        }
        pushSession('', '', all);
      } else if (Array.isArray(data.tabs)) {
        pushSession(data.name, data.createdAt, data.tabs);
      }
    }

    if (!sessions.length) return { ok: false, error: 'invalid' };
    var tabCount = 0;
    for (var n = 0; n < sessions.length; n++) tabCount += sessions[n].tabs.length;
    return { ok: true, sessions: sessions, tabCount: tabCount };
  }

  /* Parse pasted import text into sessions. Accepts Markdown link lists
   * (one session) or JSON in the shapes parseJsonImport supports. Returns
   * { ok:true, sessions:[{name,createdAt,tabs}], tabCount } — names/times
   * may be '' (the UI fills localized defaults) — or { ok:false, error }
   * with error 'empty' (blank paste) or 'invalid' (unrecognized content).
   * Non-http(s) URLs are kept as inert data; restore filters them later. */
  function parseImport(text) {
    if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'empty' };
    var trimmed = text.trim();
    if (trimmed.charAt(0) === '{' || trimmed.charAt(0) === '[') {
      var data;
      try {
        data = JSON.parse(trimmed);
      } catch (err) {
        return { ok: false, error: 'invalid' };
      }
      return parseJsonImport(data);
    }
    var tabs = parseMarkdownTabs(trimmed);
    if (!tabs.length) return { ok: false, error: 'invalid' };
    return { ok: true, sessions: [{ name: '', createdAt: '', tabs: tabs }], tabCount: tabs.length };
  }

  /* Rank domains by tab count using extractDomain (www stripped, internal
   * schemes kept as "scheme://host"); tabs with an empty/missing URL and
   * unparseable URLs fall into the '' bucket (the caller labels it "other").
   * Sorted by count desc, then domain asc with '' last. */
  function domainStats(tabs) {
    var list = Array.isArray(tabs) ? tabs : [];
    var byDomain = new Map();
    for (var i = 0; i < list.length; i++) {
      var url = list[i] && list[i].url;
      var key = typeof url === 'string' && url.trim() ? extractDomain(url) : '';
      byDomain.set(key, (byDomain.get(key) || 0) + 1);
    }
    var rows = [];
    byDomain.forEach(function (count, domain) {
      rows.push({ domain: domain, count: count });
    });
    rows.sort(function (a, b) {
      if (a.domain === '') return 1;
      if (b.domain === '') return -1;
      if (b.count !== a.count) return b.count - a.count;
      return a.domain < b.domain ? -1 : a.domain > b.domain ? 1 : 0;
    });
    return rows;
  }

  /* Duplicate rate in percent with 1 decimal, relative to the list length
   * (duplicates ÷ total, same normalizeUrl rules as findDuplicates). */
  function duplicateRate(tabs) {
    var list = Array.isArray(tabs) ? tabs : [];
    if (!list.length) return 0;
    var dup = findDuplicates(list);
    return Math.round(dup.duplicateCount / list.length * 1000) / 10;
  }

  /* Saved sessions ranked by tab count, largest first, capped at `top`.
   * Sessions without a usable tabs array count as 0 and keep their order slot. */
  function sessionStats(sessions, top) {
    var list = Array.isArray(sessions) ? sessions : [];
    var n = typeof top === 'number' && top > 0 ? Math.floor(top) : 5;
    var rows = [];
    for (var i = 0; i < list.length; i++) {
      var session = list[i] || {};
      rows.push({
        id: session.id == null ? String(i) : String(session.id),
        name: session.name == null ? '' : String(session.name),
        count: Array.isArray(session.tabs) ? session.tabs.length : 0
      });
    }
    rows.sort(function (a, b) { return b.count - a.count; });
    return rows.slice(0, n);
  }

  /* Only http(s) URLs may be reopened via chrome.windows.create on restore. */
  function isRestorableUrl(url) {
    if (typeof url !== 'string' || !url.trim()) return false;
    try {
      var u = new URL(url.trim());
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch (err) {
      return false;
    }
  }

  return {
    normalizeUrl: normalizeUrl,
    findDuplicates: findDuplicates,
    escapeMdTitle: escapeMdTitle,
    mdLinkUrl: mdLinkUrl,
    sanitizeSessionName: sanitizeSessionName,
    toMarkdown: toMarkdown,
    toPlainText: toPlainText,
    toJson: toJson,
    extractDomain: extractDomain,
    domainStats: domainStats,
    duplicateRate: duplicateRate,
    sessionStats: sessionStats,
    isRestorableUrl: isRestorableUrl,
    filterForExport: filterForExport,
    parseMarkdownTabs: parseMarkdownTabs,
    parseImport: parseImport,
    chunk: chunk,
    isQuotaError: isQuotaError,
    validateSessions: validateSessions
  };
});
