'use strict';
/* Zero-dependency tests that extract the pure logic block from index.html. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const htmlPath = path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const match = html.match(/<script id="naiwa-pure">([\s\S]*?)<\/script>/);
assert.ok(match, 'index.html must contain <script id="naiwa-pure">');

const sandbox = {};
vm.runInNewContext(match[1], vm.createContext(sandbox), { filename: 'index.html#naiwa-pure' });
const API = sandbox.__NAIWA_STACK__;
assert.ok(API, 'pure logic must expose globalThis.__NAIWA_STACK__');

const { trimBlock, speedForHeight, colorForHeight, comboWiden, CONFIG } = API;
const P = { x: 100, w: 100 };
let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log('  ok  ' + name);
}
/* vm-created objects have a different realm prototype, so compare fields explicitly */
function assertRect(actual, expected) {
  assert.ok(actual, 'expected a rect');
  assert.equal(actual.x, expected.x, 'rect.x');
  assert.equal(actual.w, expected.w, 'rect.w');
}

console.log('Naiwa Stack pure-logic tests');

check('perfect snap aligns center and keeps full width', () => {
  const r = trimBlock(P, { x: 104, w: 100 });
  assert.equal(r.perfect, true);
  assert.equal(r.gameOver, false);
  assertRect(r.kept, { x: 100, w: 100 });
  assert.equal(r.cut, null);
  assert.equal(r.combo, 1);
  assert.equal(r.widened, false);
});

check('perfect snap works at negative offset within threshold', () => {
  const r = trimBlock(P, { x: 96, w: 100 }, { combo: 1 });
  assert.equal(r.perfect, true);
  assertRect(r.kept, { x: 100, w: 100 });
  assert.equal(r.combo, 2);
});

check('perfect threshold boundary is inclusive', () => {
  const r = trimBlock(P, { x: 106, w: 100 });
  assert.equal(r.perfect, true);
});

check('left overhang is trimmed and falls as cut piece', () => {
  const r = trimBlock(P, { x: 80, w: 100 });
  assert.equal(r.perfect, false);
  assert.equal(r.gameOver, false);
  assertRect(r.kept, { x: 100, w: 80 });
  assertRect(r.cut, { x: 80, w: 20 });
  assert.equal(r.combo, 0);
});

check('right overhang is trimmed and kept shrinks', () => {
  const r = trimBlock(P, { x: 120, w: 100 });
  assert.equal(r.perfect, false);
  assert.equal(r.gameOver, false);
  assertRect(r.kept, { x: 120, w: 80 });
  assertRect(r.cut, { x: 200, w: 20 });
});

check('exact edge touch (zero overlap) is game over', () => {
  const r = trimBlock(P, { x: 200, w: 100 });
  assert.equal(r.gameOver, true);
  assert.equal(r.kept, null);
  assert.equal(r.perfect, false);
  assertRect(r.cut, { x: 200, w: 100 });
});

check('exact left edge touch is game over', () => {
  const r = trimBlock(P, { x: 0, w: 100 });
  assert.equal(r.gameOver, true);
  assert.equal(r.kept, null);
});

check('total miss to the right is game over', () => {
  const r = trimBlock(P, { x: 260, w: 100 });
  assert.equal(r.gameOver, true);
  assert.equal(r.kept, null);
  assert.equal(r.cut.w, 100);
});

check('total miss to the left is game over', () => {
  const r = trimBlock(P, { x: -150, w: 100 });
  assert.equal(r.gameOver, true);
  assert.equal(r.kept, null);
  assert.equal(r.cut.w, 100);
});

check('narrow block contained inside previous stays uncut', () => {
  const r = trimBlock(P, { x: 145, w: 40 });
  assert.equal(r.gameOver, false);
  assert.equal(r.perfect, false);
  assertRect(r.kept, { x: 145, w: 40 });
  assert.equal(r.cut, null);
});

check('perfect 3-combo widens block symmetrically', () => {
  const prev = { x: 50, w: 160 };
  const r = trimBlock(prev, { x: 50, w: 160 }, { combo: 2, maxWidth: 180, widenAmount: 10 });
  assert.equal(r.perfect, true);
  assert.equal(r.widened, true);
  assertRect(r.kept, { x: 45, w: 170 });
});

check('widen cap prevents exceeding base width', () => {
  const r = comboWiden(175, 3, { maxWidth: 180, widenAmount: 10 });
  assertRect(r, { w: 180, widened: true });
  const r2 = comboWiden(180, 6, { maxWidth: 180, widenAmount: 10 });
  assertRect(r2, { w: 180, widened: false });
  const r3 = trimBlock({ x: 20, w: 180 }, { x: 20, w: 180 }, { combo: 5, maxWidth: 180 });
  assert.equal(r3.perfect, true);
  assert.equal(r3.widened, false);
  assertRect(r3.kept, { x: 20, w: 180 });
});

check('combo widening only happens every 3rd perfect', () => {
  assert.equal(comboWiden(140, 1, { widenEvery: 3, widenAmount: 10 }).widened, false);
  assert.equal(comboWiden(140, 2, { widenEvery: 3, widenAmount: 10 }).widened, false);
  assert.equal(comboWiden(140, 3, { widenEvery: 3, widenAmount: 10, maxWidth: 180 }).w, 150);
  assert.equal(comboWiden(140, 4, { widenEvery: 3, widenAmount: 10 }).widened, false);
});

check('speed is monotonic non-decreasing with height and capped', () => {
  let prev = speedForHeight(0);
  assert.equal(prev, CONFIG.BASE_SPEED);
  for (let h = 1; h <= 200; h++) {
    const cur = speedForHeight(h);
    assert.ok(cur >= prev, 'speed must not decrease at height ' + h);
    assert.ok(cur <= CONFIG.MAX_SPEED, 'speed must stay capped');
    prev = cur;
  }
  assert.equal(speedForHeight(1000), CONFIG.MAX_SPEED);
  assert.equal(speedForHeight(-5), CONFIG.BASE_SPEED);
});

check('colorForHeight is deterministic and cycles through palette', () => {
  assert.equal(colorForHeight(3), CONFIG.PALETTE[3]);
  assert.equal(colorForHeight(3), colorForHeight(3));
  assert.equal(colorForHeight(CONFIG.PALETTE.length), CONFIG.PALETTE[0]);
  assert.equal(colorForHeight(-1), CONFIG.PALETTE[CONFIG.PALETTE.length - 1]);
});

check('scaled options work for responsive units', () => {
  const u = 0.75;
  const prev = { x: 100, w: 160 * u };
  const cur = { x: 100 + 4 * u, w: 160 * u };
  const r = trimBlock(prev, cur, {
    perfectThreshold: CONFIG.PERFECT_THRESHOLD * u,
    maxWidth: CONFIG.BASE_WIDTH * u,
    widenAmount: CONFIG.WIDEN_AMOUNT * u,
    combo: 2
  });
  assert.equal(r.perfect, true);
  assert.equal(r.widened, true);
  assert.ok(r.kept.w <= CONFIG.BASE_WIDTH * u + 1e-9);
});

console.log('All ' + passed + ' tests passed.');
