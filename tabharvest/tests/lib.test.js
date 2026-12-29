/* Zero-dependency tests for TabHarvest core logic: node tests/lib.test.js */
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

test('normalizeUrl removes hash and tracking params, keeps normal query', () => {
  assert.equal(
    lib.normalizeUrl('https://Example.COM:443/docs/guide/?utm_source=news&utm_medium=email&fbclid=123&gclid=abc&id=42&sort=asc#section-2'),
    'https://example.com/docs/guide?id=42&sort=asc'
  );
  assert.equal(
    lib.normalizeUrl('https://example.com/search?q=cats&page=2&msclkid=xyz&mc_cid=1'),
    'https://example.com/search?page=2&q=cats'
  );
});

test('normalizeUrl unifies trailing slash, host case and default ports', () => {
  assert.equal(lib.normalizeUrl('HTTPS://WWW.Example.ORG/path/'), 'https://www.example.org/path');
  assert.equal(lib.normalizeUrl('https://www.example.org/path'), 'https://www.example.org/path');
  assert.equal(lib.normalizeUrl('http://Example.com:80/'), 'http://example.com');
  assert.equal(lib.normalizeUrl('https://example.com:8443/a/'), 'https://example.com:8443/a');
  assert.equal(lib.normalizeUrl('https://example.com/p?b=2&a=1'), 'https://example.com/p?a=1&b=2');
});

test('normalizeUrl handles internal schemes and invalid input', () => {
  assert.equal(lib.normalizeUrl('chrome://NewTab/#x'), 'chrome://newtab/');
  assert.equal(lib.normalizeUrl('about:blank#top'), 'about:blank');
  assert.equal(lib.normalizeUrl(''), '');
  assert.equal(lib.normalizeUrl(null), '');
});

test('findDuplicates groups normalized URLs and keeps the first tab', () => {
  const tabs = [
    { id: 1, title: 'A', url: 'https://a.com/x?utm_source=1' },
    { id: 2, title: 'A dup', url: 'https://A.COM/x/' },
    { id: 3, title: 'A pinned dup', url: 'https://a.com/x#top', pinned: true },
    { id: 4, title: 'B', url: 'https://b.com/y' }
  ];
  const res = lib.findDuplicates(tabs);
  assert.equal(res.groups.length, 1);
  assert.equal(res.groups[0].keeperId, 1);
  assert.deepEqual(res.duplicateIds, [2, 3]);
  assert.deepEqual(res.closableIds, [2]);
  assert.deepEqual(res.pinnedKeptIds, [3]);
  assert.equal(res.duplicateCount, 2);
  assert.equal(res.closableCount, 1);
  assert.equal(res.pinnedKeptCount, 1);
});

test('findDuplicates never puts pinned tabs in the close list', () => {
  const tabs = [
    { id: 10, title: 'Pinned keeper', url: 'https://a.com/', pinned: true },
    { id: 11, title: 'Unpinned dup', url: 'https://a.com/?fbclid=9', pinned: false },
    { id: 12, title: 'Pinned dup', url: 'https://a.com/#x', pinned: true }
  ];
  const res = lib.findDuplicates(tabs);
  assert.deepEqual(res.closableIds, [11]);
  assert.deepEqual(res.pinnedKeptIds, [12]);
  assert.ok(!res.closableIds.includes(10) && !res.closableIds.includes(12));
});

test('findDuplicates returns empty results when all URLs are unique', () => {
  const res = lib.findDuplicates([
    { id: 1, url: 'https://a.com/1' },
    { id: 2, url: 'https://a.com/2' }
  ]);
  assert.equal(res.groups.length, 0);
  assert.equal(res.duplicateCount, 0);
  assert.equal(res.closableCount, 0);
  assert.equal(res.pinnedKeptCount, 0);
});

test('escapeMdTitle escapes brackets and collapses whitespace', () => {
  assert.equal(lib.escapeMdTitle('[Docs]  Title\nHere'), '\\[Docs\\] Title Here');
  assert.equal(lib.escapeMdTitle(null), '');
});

test('toMarkdown produces plain bullet list and grouped document', () => {
  const tabs = [
    { title: '[Guide]', url: 'https://a.com/guide' },
    { title: 'Notes', url: 'https://b.com/notes' }
  ];
  assert.equal(
    lib.toMarkdown(tabs),
    '- [\\[Guide\\]](https://a.com/guide)\n- [Notes](https://b.com/notes)'
  );
  const doc = lib.toMarkdown(tabs, {
    title: 'TabHarvest Tab List',
    exportedAt: 'Exported: 2026-12-28 10:00',
    sections: [
      { heading: 'Window 1', tabs: [tabs[0]] },
      { heading: 'Window 2', tabs: [tabs[1]] }
    ]
  });
  assert.ok(doc.startsWith('# TabHarvest Tab List\n\n> Exported: 2026-12-28 10:00'));
  assert.ok(doc.includes('## Window 1\n\n- [\\[Guide\\]](https://a.com/guide)'));
  assert.ok(doc.includes('## Window 2\n\n- [Notes](https://b.com/notes)'));
});

test('isRestorableUrl allows http(s) and rejects browser-internal or ephemeral URLs', () => {
  assert.equal(lib.isRestorableUrl('https://example.com/a'), true);
  assert.equal(lib.isRestorableUrl('http://localhost:8080/'), true);
  const blocked = [
    'chrome://newtab/', 'chrome://extensions/', 'edge://settings/', 'about:blank',
    'chrome-extension://abcdef/popup.html', 'javascript:alert(1)', 'data:text/html,hi',
    'blob:https://example.com/uuid', 'file:///tmp/a.html', '', null, 'not a url'
  ];
  blocked.forEach((url) => {
    assert.equal(lib.isRestorableUrl(url), false, 'expected false for ' + url);
  });
});

test('escapeMdTitle escapes backslashes before brackets so links never break', () => {
  // A trailing backslash used to swallow the closing "]" of the link text.
  const md = lib.toMarkdown([{ title: 'abc\\', url: 'https://a.com/' }]);
  assert.equal(md, '- [abc\\\\](https://a.com/)');
  assert.equal(lib.escapeMdTitle('a\\[b]c'), 'a\\\\\\[b\\]c');
});

test('toMarkdown percent-encodes parentheses and spaces in URLs', () => {
  const md = lib.toMarkdown([
    { title: 'Wiki', url: 'https://en.wikipedia.org/wiki/Foo_(bar)' },
    { title: 'Space', url: 'https://a.com/a b' }
  ]);
  assert.equal(md,
    '- [Wiki](https://en.wikipedia.org/wiki/Foo_%28bar%29)\n' +
    '- [Space](https://a.com/a%20b)');
});

test('toMarkdown skips tabs with neither title nor url', () => {
  const md = lib.toMarkdown([
    { title: '', url: '' },
    null,
    { title: 'Real', url: 'https://a.com/' },
    { title: '', url: 'https://b.com/' }
  ]);
  assert.equal(md, '- [Real](https://a.com/)\n- [https://b.com/](https://b.com/)');
});

test('toMarkdown survives null or non-array input', () => {
  assert.equal(lib.toMarkdown(null), '');
  assert.equal(lib.toMarkdown(undefined), '');
  assert.equal(lib.toMarkdown('nope'), '');
  assert.equal(lib.toMarkdown([{ title: 'X', url: 'https://a.com/' }]), '- [X](https://a.com/)');
});

test('toMarkdown keeps headings with zero tabs but emits no stray rows', () => {
  const doc = lib.toMarkdown([], {
    title: 'Doc',
    sections: [{ heading: 'Window 1', tabs: [] }, { heading: 'Window 2', tabs: [] }]
  });
  assert.equal(doc, '# Doc\n\n## Window 1\n\n\n## Window 2\n');
});

test('normalizeUrl strips ftp default port 21 like http/https defaults', () => {
  assert.equal(lib.normalizeUrl('ftp://Files.Example.COM:21/pub/'), 'ftp://files.example.com/pub');
  assert.equal(lib.normalizeUrl('ftp://files.example.com:2121/pub'), 'ftp://files.example.com:2121/pub');
});

test('normalizeUrl treats differently-encoded but equivalent queries as the same key', () => {
  assert.equal(
    lib.normalizeUrl('https://a.com/p?q=%2f+b'),
    lib.normalizeUrl('https://a.com/p?q=%2F%20b')
  );
  assert.equal(
    lib.normalizeUrl('https://a.com/p?q=a%20b'),
    lib.normalizeUrl('https://a.com/p?q=a+b')
  );
});

test('normalizeUrl keeps unicode and reserved characters in query values', () => {
  // A percent-encoded "&" inside a value must not split into a separate param.
  assert.equal(
    lib.normalizeUrl('https://a.com/s?kw=%E7%8C%AB%26x%3D2'),
    'https://a.com/s?kw=%E7%8C%AB%26x%3D2'
  );
  assert.equal(
    lib.normalizeUrl('https://a.com/s?kw=猫&x=1'),
    'https://a.com/s?kw=%E7%8C%AB&x=1'
  );
});

test('findDuplicates ignores tabs with empty, whitespace or missing urls', () => {
  const res = lib.findDuplicates([
    { id: 1, url: '' },
    { id: 2, url: '   ' },
    { id: 3 },
    { id: 4, url: 'https://a.com/' },
    { id: 5, url: 'https://a.com/' }
  ]);
  assert.equal(res.groups.length, 1);
  assert.deepEqual(res.duplicateIds, [5]);
  assert.deepEqual(res.closableIds, [5]);
});

test('findDuplicates returns empty result for null, non-array or empty input', () => {
  for (const bad of [null, undefined, 'x', 42, {}, []]) {
    const res = lib.findDuplicates(bad);
    assert.equal(res.groups.length, 0, 'groups empty for ' + JSON.stringify(bad));
    assert.equal(res.duplicateCount, 0);
    assert.equal(res.closableCount, 0);
    assert.deepEqual(res.closableIds, []);
  }
});

test('findDuplicates merges tabs differing only by tracking params or hash', () => {
  const res = lib.findDuplicates([
    { id: 1, url: 'https://a.com/p' },
    { id: 2, url: 'https://a.com/p#top' },
    { id: 3, url: 'https://a.com/p/?utm_source=x&utm_medium=y' },
    { id: 4, url: 'https://a.com/other' }
  ]);
  assert.equal(res.groups.length, 1);
  assert.equal(res.groups[0].keeperId, 1);
  assert.deepEqual(res.duplicateIds, [2, 3]);
});

test('findDuplicates handles many same-url tabs keeping only the first closable', () => {
  const tabs = [1, 2, 3, 4, 5].map((n) => ({ id: n, url: 'https://a.com/x' }));
  const res = lib.findDuplicates(tabs);
  assert.equal(res.duplicateIds.length, 4);
  assert.deepEqual(res.closableIds, [2, 3, 4, 5]);
  assert.equal(res.groups[0].keeperId, 1);
  assert.equal(res.groups[0].tabs.length, 5);
});

test('sanitizeSessionName collapses whitespace and caps length', () => {
  assert.equal(lib.sanitizeSessionName('  a \n\t b  c '), 'a b c');
  assert.equal(lib.sanitizeSessionName(null), '');
  assert.equal(lib.sanitizeSessionName('x'.repeat(150)).length, 100);
  assert.equal(lib.sanitizeSessionName('x'.repeat(150), 20), 'x'.repeat(20));
  assert.equal(lib.sanitizeSessionName('x'.repeat(10), 0), 'x'.repeat(10), 'non-positive max falls back to 100');
});

test('isRestorableUrl trims whitespace and rejects whitespace-only input', () => {
  assert.equal(lib.isRestorableUrl('  https://a.com/  '), true);
  assert.equal(lib.isRestorableUrl('   '), false);
  assert.equal(lib.isRestorableUrl(undefined), false);
  assert.equal(lib.isRestorableUrl(42), false);
});

test('extractDomain returns host without www for web URLs', () => {
  assert.equal(lib.extractDomain('https://www.example.com/a?b=1'), 'example.com');
  assert.equal(lib.extractDomain('HTTPS://Docs.Example.ORG/path'), 'docs.example.org');
  assert.equal(lib.extractDomain('http://Sub-Domain.Example.NET:8080/'), 'sub-domain.example.net');
  assert.equal(lib.extractDomain('ftp://files.example.com/pub'), 'files.example.com');
});

test('extractDomain keys internal schemes by scheme and rejects bad input', () => {
  assert.equal(lib.extractDomain('chrome://newtab/'), 'chrome://newtab');
  assert.equal(lib.extractDomain('chrome://extensions/'), 'chrome://extensions');
  assert.equal(lib.extractDomain('about:blank'), 'about://');
  assert.equal(lib.extractDomain(''), '');
  assert.equal(lib.extractDomain('   '), '');
  assert.equal(lib.extractDomain(null), '');
  assert.equal(lib.extractDomain('not a url'), '');
});

test('toJson emits app metadata, scope, count and normalized sections', () => {
  const tabs = [
    { title: 'A', url: 'https://a.com/x' },
    { title: '', url: '' },
    { title: 'B', url: 'https://b.com/y' }
  ];
  const doc = JSON.parse(lib.toJson(tabs, {
    exportedAt: 'Exported: 2026-12-28 10:00',
    scope: 'all',
    sections: [{ heading: 'Window 1', tabs }]
  }));
  assert.equal(doc.app, 'TabHarvest');
  assert.equal(doc.exportedAt, 'Exported: 2026-12-28 10:00');
  assert.equal(doc.scope, 'all');
  assert.equal(doc.count, 3);
  assert.equal(doc.sections.length, 1);
  assert.equal(doc.sections[0].heading, 'Window 1');
  assert.deepEqual(doc.sections[0].tabs, [
    { title: 'A', url: 'https://a.com/x' },
    { title: '', url: '' },
    { title: 'B', url: 'https://b.com/y' }
  ]);
});

test('toJson survives null, non-array and sectionless input', () => {
  const doc = JSON.parse(lib.toJson(null));
  assert.equal(doc.app, 'TabHarvest');
  assert.equal(doc.count, 0);
  assert.deepEqual(doc.sections, [{ heading: '', tabs: [] }]);
  assert.equal(JSON.parse(lib.toJson('nope')).count, 0);
  assert.equal(JSON.parse(lib.toJson([{ title: 'X', url: 'https://a.com/' }])).count, 1);
});

test('toPlainText renders title, export time, bracketed headings and title (url) rows', () => {
  const tabs = [
    { title: '  Docs  ', url: 'https://a.com/guide' },
    { title: '', url: 'https://b.com/' },
    { title: 'Only Title', url: '' },
    { title: '', url: '' }
  ];
  const text = lib.toPlainText(tabs, {
    title: 'TabHarvest Tab List',
    exportedAt: 'Exported: 2026-12-28 10:00',
    sections: [{ heading: 'Window 1', tabs }, { heading: '', tabs: [] }]
  });
  assert.equal(text,
    'TabHarvest Tab List\n' +
    '\n' +
    'Exported: 2026-12-28 10:00\n' +
    '\n' +
    '[Window 1]\n' +
    'Docs (https://a.com/guide)\n' +
    'https://b.com/\n' +
    'Only Title\n');
});

test('toPlainText survives null or non-array input', () => {
  assert.equal(lib.toPlainText(null), '');
  assert.equal(lib.toPlainText(undefined), '');
  assert.equal(lib.toPlainText('nope'), '');
  assert.equal(lib.toPlainText([{ title: 'X', url: 'https://a.com/' }]), 'X (https://a.com/)');
});

test('filterForExport drops pinned tabs only when includePinned is false', () => {
  const tabs = [
    { id: 1, title: 'P1', url: 'https://a.com/1', pinned: true },
    { id: 2, title: 'N', url: 'https://a.com/2' },
    { id: 3, title: 'P2', url: 'https://a.com/3', pinned: true },
    { id: 4, title: 'N2', url: 'https://a.com/4', pinned: false }
  ];
  const kept = lib.filterForExport(tabs, { includePinned: false, dedup: 'all' });
  assert.deepEqual(kept.map(t => t.id), [2, 4]);
  const all = lib.filterForExport(tabs, { includePinned: true, dedup: 'all' });
  assert.deepEqual(all.map(t => t.id), [1, 2, 3, 4]);
  // Default (no options) keeps everything, mirroring the UI default.
  assert.deepEqual(lib.filterForExport(tabs).map(t => t.id), [1, 2, 3, 4]);
});

test('filterForExport dedup url keeps the first of each normalized group in order', () => {
  const tabs = [
    { id: 1, url: 'https://a.com/x?utm_source=1' },
    { id: 2, url: 'https://A.COM/x/' },
    { id: 3, url: 'https://a.com/x#top' },
    { id: 4, url: 'https://b.com/y' },
    { id: 5, url: 'https://b.com/y?fbclid=9' }
  ];
  const out = lib.filterForExport(tabs, { dedup: 'url' });
  assert.deepEqual(out.map(t => t.id), [1, 4]);
  const all = lib.filterForExport(tabs, { dedup: 'all' });
  assert.deepEqual(all.map(t => t.id), [1, 2, 3, 4, 5]);
});

test('filterForExport never collapses empty urls and survives bad input', () => {
  const tabs = [
    { id: 1, url: '' },
    { id: 2, url: '   ' },
    { id: 3 },
    { id: 4, url: 'https://a.com/' }
  ];
  const out = lib.filterForExport(tabs, { dedup: 'url' });
  assert.deepEqual(out.map(t => t.id), [1, 2, 3, 4]);
  assert.deepEqual(lib.filterForExport(null, { dedup: 'url' }), []);
  assert.deepEqual(lib.filterForExport('nope'), []);
});

test('parseMarkdownTabs extracts exported bullets, numbered lists and bare URLs', () => {
  const md = [
    '# Some doc',
    '',
    '- [\\[Guide\\]](https://a.com/guide)',
    '* [Notes](https://b.com/notes)',
    '3. [Third](https://c.com/third)',
    '',
    'Random prose line',
    'https://d.com/bare',
    '- [No Url]()',
    '- [](https://e.com/empty-title)'
  ].join('\n');
  assert.deepEqual(lib.parseMarkdownTabs(md), [
    { title: '[Guide]', url: 'https://a.com/guide' },
    { title: 'Notes', url: 'https://b.com/notes' },
    { title: 'Third', url: 'https://c.com/third' },
    { title: '', url: 'https://d.com/bare' },
    { title: '', url: 'https://e.com/empty-title' }
  ]);
  assert.deepEqual(lib.parseMarkdownTabs(null), []);
  assert.deepEqual(lib.parseMarkdownTabs('no links here'), []);
});

test('parseMarkdownTabs round-trips exported Markdown with escaped titles and urls', () => {
  const tabs = [
    { title: 'abc\\', url: 'https://a.com/x' },
    { title: 'Wiki', url: 'https://en.wikipedia.org/wiki/Foo_(bar)' }
  ];
  const md = lib.toMarkdown(tabs);
  const parsed = lib.parseMarkdownTabs(md);
  assert.deepEqual(parsed, [
    { title: 'abc\\', url: 'https://a.com/x' },
    { title: 'Wiki', url: 'https://en.wikipedia.org/wiki/Foo_%28bar%29' }
  ]);
});

test('parseImport parses a Markdown list into one unnamed session', () => {
  const res = lib.parseImport('- [A](https://a.com/)\n- [B](https://b.com/)');
  assert.equal(res.ok, true);
  assert.equal(res.tabCount, 2);
  assert.equal(res.sessions.length, 1);
  assert.equal(res.sessions[0].name, '');
  assert.equal(res.sessions[0].createdAt, '');
  assert.deepEqual(res.sessions[0].tabs, [
    { title: 'A', url: 'https://a.com/' },
    { title: 'B', url: 'https://b.com/' }
  ]);
});

test('parseImport parses the TabHarvest JSON export envelope into one session', () => {
  const envelope = JSON.parse(lib.toJson(
    [{ title: 'A', url: 'https://a.com/' }, { title: 'B', url: 'https://b.com/' }],
    { exportedAt: 'Exported: x', scope: 'all', sections: [{ heading: 'W1', tabs: [{ title: 'A', url: 'https://a.com/' }] }, { heading: 'W2', tabs: [{ title: 'B', url: 'https://b.com/' }] }] }
  ));
  const res = lib.parseImport(JSON.stringify(envelope));
  assert.equal(res.ok, true);
  assert.equal(res.sessions.length, 1);
  assert.equal(res.tabCount, 2);
  assert.deepEqual(res.sessions[0].tabs, [
    { title: 'A', url: 'https://a.com/' },
    { title: 'B', url: 'https://b.com/' }
  ]);
});

test('parseImport accepts a JSON array of sessions and of plain tabs', () => {
  const sessions = [
    { name: 'Work', createdAt: '2026-12-28T09:00:00.000Z', tabs: [{ title: 'A', url: 'https://a.com/' }, null, { title: '', url: '' }] },
    { name: 42, tabs: 'oops' },
    { name: 'Empty', tabs: [] },
    'junk'
  ];
  const res = lib.parseImport(JSON.stringify(sessions));
  assert.equal(res.ok, true);
  assert.equal(res.sessions.length, 1, 'only sessions with usable tabs survive');
  assert.equal(res.sessions[0].name, 'Work');
  assert.equal(res.sessions[0].createdAt, '2026-12-28T09:00:00.000Z');
  assert.deepEqual(res.sessions[0].tabs, [{ title: 'A', url: 'https://a.com/' }]);

  const tabsRes = lib.parseImport(JSON.stringify([{ title: 'T', url: 'https://t.com/' }, { url: 'https://u.com/' }]));
  assert.equal(tabsRes.ok, true);
  assert.equal(tabsRes.sessions.length, 1);
  assert.deepEqual(tabsRes.sessions[0].tabs, [
    { title: 'T', url: 'https://t.com/' },
    { title: '', url: 'https://u.com/' }
  ]);
});

test('parseImport accepts a single session object and coerces bad fields', () => {
  const res = lib.parseImport(JSON.stringify({ name: 'Solo', createdAt: 123, tabs: [{ title: 7, url: ' https://s.com/' }] }));
  assert.equal(res.ok, true);
  assert.deepEqual(res.sessions, [{ name: 'Solo', createdAt: '123', tabs: [{ title: '7', url: 'https://s.com/' }] }]);
});

test('parseImport keeps non-http URLs as data and reports empty/invalid errors', () => {
  const res = lib.parseImport('- [NT](chrome://newtab/)');
  assert.equal(res.ok, true, 'non-http urls stay as inert data');
  assert.deepEqual(res.sessions[0].tabs, [{ title: 'NT', url: 'chrome://newtab/' }]);

  assert.deepEqual(lib.parseImport('   '), { ok: false, error: 'empty' });
  assert.deepEqual(lib.parseImport(''), { ok: false, error: 'empty' });
  assert.deepEqual(lib.parseImport('plain words only'), { ok: false, error: 'invalid' });
  assert.deepEqual(lib.parseImport('{broken json'), { ok: false, error: 'invalid' });
  assert.deepEqual(lib.parseImport('{"app":"TabHarvest","sections":[]}'), { ok: false, error: 'invalid' });
  assert.deepEqual(lib.parseImport('[1,2,3]'), { ok: false, error: 'invalid' });
  assert.deepEqual(lib.parseImport('{"nope":true}'), { ok: false, error: 'invalid' });
});

test('domainStats ranks domains by count, empty bucket last on ties', () => {
  const tabs = [
    { url: 'https://www.a.com/x' },
    { url: 'https://a.com/y' },
    { url: 'https://b.org/z' },
    { url: 'chrome://newtab/' },
    { url: 'about:blank' },
    { url: '' },
    {},
    { url: 'not a url' }
  ];
  const rows = lib.domainStats(tabs);
  assert.deepEqual(rows.map((r) => r.domain), ['a.com', 'about://', 'b.org', 'chrome://newtab', '']);
  assert.deepEqual(rows.map((r) => r.count), [2, 1, 1, 1, 3]);
  // Non-array / empty input
  assert.deepEqual(lib.domainStats(null), []);
  assert.deepEqual(lib.domainStats([]), []);
});

test('domainStats sorts equal counts alphabetically', () => {
  const tabs = [
    { url: 'https://z.com/' },
    { url: 'https://a.com/' },
    { url: 'https://m.net/' },
    { url: 'https://a.com/2' }
  ];
  const rows = lib.domainStats(tabs);
  assert.deepEqual(rows.map((r) => r.domain), ['a.com', 'm.net', 'z.com']);
  assert.deepEqual(rows.map((r) => r.count), [2, 1, 1]);
});

test('duplicateRate returns percent with 1 decimal, 0 for empty input', () => {
  assert.equal(lib.duplicateRate([]), 0);
  assert.equal(lib.duplicateRate(null), 0);
  const tabs = [];
  for (let i = 0; i < 10; i++) {
    tabs.push({ id: i * 2 + 1, url: 'https://s.com/p/' + i });
    tabs.push({ id: i * 2 + 2, url: 'https://S.com/p/' + i + '/?utm_source=x#h' });
  }
  assert.equal(lib.duplicateRate(tabs), 50); // 10 dups / 20 tabs
  assert.equal(lib.duplicateRate([{ url: 'https://a.com/' }]), 0);
  // 1 dup out of 3 tabs → 33.3%
  assert.equal(lib.duplicateRate([
    { url: 'https://a.com/' }, { url: 'https://a.com/?utm_source=x' }, { url: 'https://b.com/' }
  ]), 33.3);
});

test('sessionStats ranks sessions by tab count and caps at top n', () => {
  const sessions = [
    { id: 'a', name: 'Small', tabs: [{ url: 'https://a.com/' }] },
    { id: 'b', name: 'Big', tabs: [{ url: 'https://a.com/' }, { url: 'https://b.com/' }, { url: 'https://c.com/' }] },
    { id: 'c', name: 'Mid', tabs: [{ url: 'https://a.com/' }, { url: 'https://b.com/' }] },
    { id: 'd', name: 'Broken', tabs: 'oops' },
    { id: 'e', name: 'Empty', tabs: [] }
  ];
  const rows = lib.sessionStats(sessions, 5);
  assert.deepEqual(rows.map((r) => r.id), ['b', 'c', 'a', 'd', 'e']);
  assert.deepEqual(rows.map((r) => r.count), [3, 2, 1, 0, 0]);
  assert.deepEqual(lib.sessionStats(sessions, 2).map((r) => r.id), ['b', 'c']);
  assert.equal(lib.sessionStats(sessions, 0).length, 5, 'non-positive top falls back to 5');
  assert.deepEqual(lib.sessionStats(null, 5), []);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exitCode = 1;
