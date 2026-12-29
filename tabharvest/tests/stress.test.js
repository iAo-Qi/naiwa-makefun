/* Zero-dependency stress tests for TabHarvest core logic: node tests/stress.test.js
 * Round 5: bulk-tab performance (500+), robustness of new lib helpers, quota detection. */
'use strict';

const assert = require('node:assert/strict');
const lib = require('../extension/lib.js');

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

function elapsedMs(t0) {
  return Number(process.hrtime.bigint() - t0) / 1e6;
}

/* Build `pairs` unique pages, each with an original tab and a duplicate variant
 * (tracking params + hash + trailing slash + host case), 1200 tabs for 600 pairs. */
function makeBulkTabs(pairs) {
  const tabs = [];
  let id = 1;
  for (let p = 0; p < pairs; p++) {
    const base = 'https://site' + (p % 97) + '.example.com/page/' + p;
    tabs.push({ id: id++, title: 'Page ' + p, url: base, windowId: p % 3 });
    tabs.push({
      id: id++, title: 'Page ' + p + ' dup',
      url: 'HTTPS://Site' + (p % 97) + '.EXAMPLE.com/page/' + p + '/?utm_source=news&fbclid=x#frag',
      windowId: p % 3,
      pinned: p === 499
    });
  }
  return tabs;
}

test('findDuplicates handles 1200 tabs (600 dup pairs) correctly and fast', () => {
  const tabs = makeBulkTabs(600);
  const t0 = process.hrtime.bigint();
  const res = lib.findDuplicates(tabs);
  const ms = elapsedMs(t0);
  assert.equal(res.duplicateCount, 600, 'one duplicate per pair');
  assert.equal(res.closableCount, 599, 'pinned dup excluded from closable');
  assert.deepEqual(res.pinnedKeptIds, [1000], 'pinned dup tab id kept');
  for (let p = 0; p < 600; p++) {
    const keeper = res.groups[p];
    assert.equal(keeper.keeperId, p * 2 + 1, 'keeper is the original tab, pair ' + p);
    assert.deepEqual(keeper.duplicateIds, [p * 2 + 2]);
  }
  assert.ok(ms < 1000, 'must finish in under 1s, took ' + ms.toFixed(1) + 'ms');
  console.log('      findDuplicates on 1200 tabs: ' + ms.toFixed(1) + 'ms');
});

test('normalizeUrl processes 3000 mixed URLs without error and fast', () => {
  const urls = [];
  for (let i = 0; i < 3000; i++) {
    urls.push([
      'https://www.Site' + (i % 50) + '.com:443/p/' + i + '?b=2&a=1&utm_' + i + '=x#h',
      'http://site' + (i % 50) + '.com:80/' + i + '?gclid=' + i,
      'chrome://newtab/' + i,
      'not a url at all ' + i,
      ''
    ][i % 5]);
  }
  const t0 = process.hrtime.bigint();
  const out = urls.map((u) => lib.normalizeUrl(u));
  const ms = elapsedMs(t0);
  assert.equal(out.length, 3000);
  assert.equal(out[0], 'https://www.site0.com/p/0?a=1&b=2');
  assert.equal(out[3000 - 1], '');
  out.forEach((v, i) => assert.equal(typeof v, 'string', 'string result at ' + i));
  assert.ok(ms < 1500, 'must finish in under 1.5s, took ' + ms.toFixed(1) + 'ms');
  console.log('      normalizeUrl on 3000 urls: ' + ms.toFixed(1) + 'ms');
});

test('serializers handle 3000 tabs: correct line counts and JSON count', () => {
  const tabs = [];
  for (let i = 0; i < 3000; i++) {
    tabs.push({ title: 'T' + i, url: 'https://s' + (i % 100) + '.com/' + i });
  }
  const md = lib.toMarkdown(tabs);
  assert.equal(md.split('\n').length, 3000);
  const txt = lib.toPlainText(tabs);
  assert.equal(txt.split('\n').length, 3000);
  const doc = JSON.parse(lib.toJson(tabs, { sections: [{ heading: 'All', tabs }] }));
  assert.equal(doc.count, 3000);
  assert.equal(doc.sections[0].tabs.length, 3000);
});

test('extractDomain groups 2000 tabs into the expected 4 domains', () => {
  const tabs = [];
  const hosts = ['a.com', 'www.b.org', 'docs.c.net', ''];
  for (let i = 0; i < 2000; i++) {
    const h = hosts[i % 4];
    tabs.push({ id: i + 1, url: h ? 'https://' + h + '/x/' + i : 'chrome://newtab/x/' + i });
  }
  const counts = { 'a.com': 0, 'b.org': 0, 'docs.c.net': 0, 'chrome://newtab': 0 };
  tabs.forEach((t) => {
    const d = lib.extractDomain(t.url);
    assert.notEqual(d, '', 'domain for ' + t.url);
    counts[d] += 1;
  });
  assert.deepEqual(counts, { 'a.com': 500, 'b.org': 500, 'docs.c.net': 500, 'chrome://newtab': 500 });
});

test('validateSessions cleans a corrupted 500-session storage dump', () => {
  const raw = [];
  for (let i = 0; i < 500; i++) {
    if (i % 5 === 0) raw.push(null);
    else if (i % 5 === 1) raw.push(42);
    else if (i % 5 === 2) raw.push({ name: 'no id', tabs: 'oops' });
    else raw.push({
      id: i % 5 === 3 ? i : undefined,
      name: i % 5 === 3 ? 'S' + i : { junk: true },
      createdAt: i % 5 === 3 ? new Date(i).toISOString() : null,
      tabs: i % 5 === 3
        ? [{ title: 'T', url: 'https://a.com/' }, null, 'junk', {}, { url: 123 }]
        : undefined
    });
  }
  const clean = lib.validateSessions(raw);
  assert.equal(clean.length, 300, 'three valid shapes out of every five');
  clean.forEach((s) => {
    assert.equal(typeof s.id, 'string');
    assert.equal(typeof s.name, 'string');
    assert.ok(Array.isArray(s.tabs));
    s.tabs.forEach((tab) => {
      assert.equal(typeof tab.title, 'string');
      assert.equal(typeof tab.url, 'string');
    });
  });
  const withTabs = clean.find((s) => s.id === '3');
  assert.deepEqual(withTabs.tabs, [{ title: 'T', url: 'https://a.com/' }, { title: '', url: '123' }]);
});

test('validateSessions survives non-array and missing input', () => {
  assert.deepEqual(lib.validateSessions(null), []);
  assert.deepEqual(lib.validateSessions(undefined), []);
  assert.deepEqual(lib.validateSessions('x'), []);
  assert.deepEqual(lib.validateSessions({}), []);
  assert.equal(lib.validateSessions([{ id: 1, tabs: [{ title: 'A', url: 'https://a.com/' }] }]).length, 1);
});

test('isQuotaError matches real chrome.storage failure messages', () => {
  assert.equal(lib.isQuotaError(new Error('QUOTA_BYTES quota exceeded.')), true);
  assert.equal(lib.isQuotaError(new Error('Max write operations per hour exceeded. MAX_WRITE_OPERATIONS quota exceeded.')), true);
  assert.equal(lib.isQuotaError({ message: 'write quota' }), true);
  assert.equal(lib.isQuotaError('Storage is full: quota'), true);
  assert.equal(lib.isQuotaError(new Error('Unknown error')), false);
  assert.equal(lib.isQuotaError(new Error('permission denied')), false);
  assert.equal(lib.isQuotaError(null), false);
  assert.equal(lib.isQuotaError(undefined), false);
});

test('sanitizeSessionName caps a 1MB paste at 100 chars', () => {
  const giant = 'x'.repeat(1024 * 1024);
  assert.equal(lib.sanitizeSessionName(giant).length, 100);
  const messy = '  \t' + 'ab '.repeat(400000) + ' ';
  assert.equal(lib.sanitizeSessionName(messy).length, 100);
});

test('chunk splits 5000 items correctly, including bad sizes', () => {
  const list = Array.from({ length: 5000 }, (_, i) => i);
  const chunks = lib.chunk(list, 500);
  assert.equal(chunks.length, 10);
  chunks.forEach((c) => assert.equal(c.length, 500));
  assert.deepEqual(lib.chunk(list, 3).length, Math.ceil(5000 / 3));
  assert.equal(lib.chunk(list, 3)[1666].length, 2, 'remainder lands in last chunk');
  assert.deepEqual(lib.chunk([], 10), []);
  assert.deepEqual(lib.chunk(null, 10), []);
  assert.deepEqual(lib.chunk([1, 2], 0).length, 2, 'non-positive size falls back to 1');
  assert.deepEqual(lib.chunk([1, 2], 0)[0], [1]);
});

test('parseImport handles a 5000-line Markdown paste fast and correctly', () => {
  const lines = [];
  for (let i = 0; i < 5000; i++) {
    if (i % 5 === 4) lines.push('prose noise ' + i);
    else lines.push('- [Page ' + i + ' \\[tag\\]](https://site' + (i % 97) + '.com/p/' + i + ')');
  }
  const t0 = process.hrtime.bigint();
  const res = lib.parseImport(lines.join('\n'));
  const ms = elapsedMs(t0);
  assert.equal(res.ok, true);
  assert.equal(res.sessions.length, 1);
  assert.equal(res.tabCount, 4000, 'prose lines are skipped');
  assert.equal(res.sessions[0].tabs[0].title, 'Page 0 [tag]');
  assert.ok(ms < 1500, 'must finish in under 1.5s, took ' + ms.toFixed(1) + 'ms');
  console.log('      parseImport on 5000-line markdown: ' + ms.toFixed(1) + 'ms');
});

test('parseImport handles a 500-session JSON dump fast and correctly', () => {
  const sessions = [];
  for (let i = 0; i < 500; i++) {
    sessions.push({
      name: 'S' + i,
      createdAt: new Date(i).toISOString(),
      tabs: [{ title: 'T' + i, url: 'https://s' + (i % 50) + '.com/' + i }, 'junk', null]
    });
  }
  const t0 = process.hrtime.bigint();
  const res = lib.parseImport(JSON.stringify(sessions));
  const ms = elapsedMs(t0);
  assert.equal(res.ok, true);
  assert.equal(res.sessions.length, 500);
  assert.equal(res.tabCount, 500, 'one usable tab per session');
  assert.equal(res.sessions[499].name, 'S499');
  assert.ok(ms < 1500, 'must finish in under 1.5s, took ' + ms.toFixed(1) + 'ms');
  console.log('      parseImport on 500-session JSON: ' + ms.toFixed(1) + 'ms');
});

test('domainStats and duplicateRate handle 5000 tabs fast and correctly', () => {
  const tabs = [];
  for (let i = 0; i < 5000; i++) {
    if (i % 5 === 4) tabs.push({ id: i + 1, url: 'chrome://newtab/' + i });
    else tabs.push({ id: i + 1, url: 'https://www.site' + (i % 40) + '.com/p/' + i });
  }
  const t0 = process.hrtime.bigint();
  const domains = lib.domainStats(tabs);
  const rate = lib.duplicateRate(tabs);
  const ms = elapsedMs(t0);
  assert.equal(domains.length, 33, '32 web domains (i%40 minus the 8 residues ≡4 mod 5) + the chrome:// bucket');
  assert.equal(domains[0].domain, 'chrome://newtab');
  assert.equal(domains[0].count, 1000);
  assert.equal(domains[1].domain, 'site0.com');
  assert.equal(domains[1].count, 125, 'each web domain gets 125 tabs');
  assert.equal(domains[domains.length - 1].domain, 'site8.com', 'string-sorted last');
  assert.equal(rate, 0, 'no duplicates in this set');
  assert.ok(ms < 1500, 'must finish in under 1.5s, took ' + ms.toFixed(1) + 'ms');
  console.log('      domainStats+duplicateRate on 5000 tabs: ' + ms.toFixed(1) + 'ms');
});

test('duplicateRate stays correct on a 1200-tab duplicate-pair bulk set', () => {
  const res = lib.duplicateRate(makeBulkTabs(600));
  assert.equal(res, 50); // 600 dups / 1200 tabs
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exitCode = 1;
