'use strict';
/* Zero-dependency deterministic DOM/canvas/WebAudio playthrough of index.html. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m => m[1]);
assert.equal(scripts.length, 2, 'index.html must contain exactly two inline scripts');

/* ---------- Deterministic clock + frame scheduler ---------- */
let nowMs = 0;
let rafQueue = [];
const FRAME_MS = 16;

function requestAnimationFrame(cb) { rafQueue.push(cb); return rafQueue.length; }
function tickFrame() {
  nowMs += FRAME_MS;
  const due = rafQueue;
  rafQueue = [];
  for (const cb of due) cb(nowMs);
}
function advance(ms) {
  const frames = Math.round(ms / FRAME_MS);
  for (let i = 0; i < frames; i++) tickFrame();
}
function advanceUntil(predicate, maxMs) {
  const maxFrames = Math.round(maxMs / FRAME_MS);
  for (let i = 0; i < maxFrames; i++) {
    tickFrame();
    const value = predicate();
    if (value) return value;
  }
  return null;
}

/* ---------- Minimal DOM / canvas / WebAudio stubs ---------- */
const VIEW_W = 390, VIEW_H = 780;
const frameBlocks = [];

function makeClassList(initial) {
  const set = new Set(initial.split(/\s+/).filter(Boolean));
  return {
    add: c => set.add(c),
    remove: c => set.delete(c),
    contains: c => set.has(c),
    toggle: (c, force) => {
      const on = force === undefined ? !set.has(c) : Boolean(force);
      if (on) set.add(c); else set.delete(c);
      return on;
    }
  };
}

function makeElement(id, tagName, classes) {
  const listeners = {};
  const attrs = {};
  return {
    id, tagName: tagName.toUpperCase(),
    classList: makeClassList(classes || ''),
    textContent: '', innerHTML: '', offsetWidth: 0,
    style: {},
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] == null ? null : attrs[k]; },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) {
      if (listeners[type]) listeners[type] = listeners[type].filter(f => f !== fn);
    },
    dispatch(type, evt) {
      for (const fn of listeners[type] || []) fn(evt || {});
    },
    click() { this.dispatch('click', { preventDefault() {}, stopPropagation() {} }); },
    blur() {}
  };
}

const ctx2d = {
  fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1, lineCap: 'butt',
  setTransform() {}, save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
  beginPath() { this._arcs = []; },
  closePath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {},
  fill() {}, stroke() {}, fillRect() {}, clearRect() {},
  createLinearGradient() { return { addColorStop() {} }; },
  arcTo(x1, y1, x2, y2) {
    /* Reconstruct rects from the game's roundRect() path helper (moveTo + 4 arcTo). */
    (this._arcs ||= []).push([x1, y1, x2, y2]);
    if (this._arcs.length === 2) {
      const left = this._arcs[1][2], right = this._arcs[0][0];
      const top = this._arcs[0][1], bottom = this._arcs[0][3];
      const w = right - left, h = bottom - top;
      if (Math.abs(h - 28) < 0.01 && w >= 100) frameBlocks.push({ x: left, w, cx: left + w / 2 });
    }
  }
};

const canvas = makeElement('game', 'canvas', '');
canvas.getContext = () => ctx2d;
canvas.getBoundingClientRect = () => ({ width: VIEW_W, height: VIEW_H, left: 0, top: 0 });

const ids = [
  ['hud', 'div', 'hidden'], ['title', 'div', 'overlay layer'],
  ['pause', 'div', 'overlay layer hidden'], ['over', 'div', 'overlay layer hidden'],
  ['score', 'div', 'score'], ['bestPill', 'div', 'best-pill'],
  ['combo', 'div', 'hidden'], ['titleBest', 'b', ''],
  ['finalScore', 'div', 'num'], ['finalBest', 'div', 'num'],
  ['newBest', 'div', 'new-best hidden'], ['toast', 'div', ''],
  ['btnStart', 'button', 'btn'], ['btnResume', 'button', 'btn'],
  ['btnAgain', 'button', 'btn'], ['btnPause', 'button', 'icon-btn'],
  ['btnMute', 'button', 'icon-btn'], ['btnRestart', 'button', 'icon-btn'],
  ['iconSound', 'svg', '']
];
const elements = { game: canvas };
for (const [id, tag, classes] of ids) elements[id] = makeElement(id, tag, classes);
const el = id => elements[id];

const store = new Map();
const localStorage = {
  getItem: k => store.has(k) ? store.get(k) : null,
  setItem: (k, v) => store.set(k, String(v))
};

function FakeAudioContext() {
  this.state = 'running';
  this.destination = {};
  Object.defineProperty(this, 'currentTime', { get: () => nowMs / 1000 });
  this.resume = () => { this.state = 'running'; };
  this.createOscillator = () => ({
    type: 'sine',
    frequency: { setValueAtTime() {} },
    connect() {}, start() {}, stop() {}
  });
  this.createGain = () => ({
    gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
    connect() {}
  });
}

const windowListeners = {};
const windowStub = {
  innerWidth: VIEW_W, innerHeight: VIEW_H, devicePixelRatio: 2,
  AudioContext: FakeAudioContext,
  matchMedia: () => ({ matches: false }),
  addEventListener(type, fn) { (windowListeners[type] ||= []).push(fn); }
};
const documentStub = {
  getElementById: id => elements[id] || null,
  activeElement: null,
  addEventListener() {}
};

const sandbox = {
  window: windowStub, document: documentStub, localStorage,
  performance: { now: () => nowMs },
  requestAnimationFrame,
  console, Math, Date, String, Number, Array, Object, Boolean, Set, Map,
  setTimeout, clearTimeout
};
vm.runInNewContext(scripts[0], vm.createContext(sandbox), { filename: 'index.html#naiwa-pure' });
vm.runInNewContext(scripts[1], sandbox, { filename: 'index.html#main' });

/* ---------- Helpers ---------- */
let passed = 0;
function ok(msg) { passed++; console.log('  ok  ' + msg); }
function check(name, fn) { fn(); ok(name); }
function key(code) {
  for (const fn of windowListeners.keydown || []) {
    fn({ code, repeat: false, preventDefault() {}, stopPropagation() {} });
  }
}
function tapCanvas() { canvas.dispatch('pointerdown', { preventDefault() {}, stopPropagation() {} }); }
function visible(id) { return !el(id).classList.contains('hidden'); }
function pickMovingCx() {
  if (!frameBlocks.length) return null;
  let best = frameBlocks[0].cx;
  for (const b of frameBlocks) {
    if (Math.abs(b.cx - VIEW_W / 2) > Math.abs(best - VIEW_W / 2)) best = b.cx;
  }
  return best;
}
function sampleMovingCx() {
  frameBlocks.length = 0;
  tickFrame();
  return pickMovingCx();
}
function analyzeBounce(samples) {
  /* Count direction reversals at the travel extremes of the sliding block. */
  let reversals = 0, leftHits = 0, rightHits = 0, lastDir = 0;
  for (let i = 1; i < samples.length; i++) {
    const d = samples[i] - samples[i - 1];
    if (Math.abs(d) < 0.5) continue;
    const dir = d > 0 ? 1 : -1;
    if (lastDir && dir !== lastDir) {
      reversals++;
      if (samples[i - 1] < VIEW_W / 2 - 150) leftHits++;
      if (samples[i - 1] > VIEW_W / 2 + 150) rightHits++;
    }
    lastDir = dir;
  }
  return { reversals, leftHits, rightHits };
}

function main() {
  console.log('Naiwa Stack deterministic smoke test');

  check('both inline scripts execute in a shared vm context', () => {
    assert.ok(sandbox.__NAIWA_STACK__, 'pure logic global must exist');
    assert.equal(typeof windowListeners.keydown[0], 'function');
    assert.equal(rafQueue.length, 1, 'one rAF callback queued at startup');
  });

  check('title screen visible, HUD hidden, initial frames render cleanly', () => {
    advance(64);
    assert.equal(visible('title'), true);
    assert.equal(visible('hud'), false);
    assert.equal(visible('over'), false);
  });

  check('tap starts the game', () => {
    tapCanvas();
    assert.equal(visible('title'), false);
    assert.equal(visible('hud'), true);
    assert.equal(visible('over'), false);
    assert.equal(el('score').textContent, '0');
  });

  let bounce;
  check('block bounces at both travel limits >= 2 times without ending the game', () => {
    const samples = [];
    for (let i = 0; i < 900; i++) {
      const cx = sampleMovingCx();
      if (cx != null) samples.push(cx);
    }
    bounce = analyzeBounce(samples);
    assert.ok(bounce.reversals >= 2, 'expected >= 2 bounces, got ' + bounce.reversals);
    assert.ok(bounce.leftHits >= 1 && bounce.rightHits >= 1,
      'expected both left and right travel limits to be hit: ' + JSON.stringify(bounce));
    assert.equal(el('score').textContent, '0', 'score unchanged while block slides');
    assert.equal(visible('over'), false, 'game-over overlay stays hidden');
    assert.equal(visible('pause'), false);
    assert.equal(visible('hud'), true);
    console.log('    bounce detail: ' + JSON.stringify(bounce));
  });

  check('aligned drop places a block and raises score to >= 1', () => {
    const cx = advanceUntil(() => {
      const c = sampleMovingCx();
      return c != null && Math.abs(c - VIEW_W / 2) <= 3 ? c : null;
    }, 5000);
    assert.ok(cx != null, 'block must pass through tower center');
    tapCanvas();
    const score = parseInt(el('score').textContent, 10);
    assert.ok(score >= 1, 'score must be >= 1 after drop, got ' + score);
    assert.equal(visible('over'), false);
  });

  check('pause button shows pause overlay, P key resumes', () => {
    el('btnPause').click();
    assert.equal(visible('pause'), true);
    const frozen = sampleMovingCx();
    advance(160);
    const still = sampleMovingCx();
    assert.ok(Math.abs(frozen - still) < 0.01, 'moving block must not advance while paused');
    advance(200); /* clear 250ms input lock */
    key('KeyP');
    assert.equal(visible('pause'), false);
    assert.equal(visible('over'), false);
  });

  check('mute toggle via button and M key', () => {
    el('btnMute').click();
    assert.equal(el('btnMute').getAttribute('aria-pressed'), 'true');
    key('KeyM');
    assert.equal(el('btnMute').getAttribute('aria-pressed'), 'false');
  });

  check('restart button resets score to 0', () => {
    el('btnRestart').click();
    assert.equal(el('score').textContent, '0');
    assert.equal(visible('title'), false);
    assert.equal(visible('over'), false);
    assert.equal(visible('hud'), true);
  });

  check('dropped total miss shows game-over overlay', () => {
    advance(320); /* clear input lock after restart */
    const cx = advanceUntil(() => {
      const c = sampleMovingCx();
      return c != null && Math.abs(c - VIEW_W / 2) > 185 ? c : null;
    }, 6000);
    assert.ok(cx != null, 'block must reach a total-miss position');
    tapCanvas();
    assert.equal(visible('over'), true, 'game-over overlay must be visible');
    assert.equal(visible('hud'), true);
    assert.equal(el('finalScore').textContent, '0');
  });

  check('tap on game-over restarts cleanly', () => {
    advance(320); /* clear input lock after endGame */
    tapCanvas();
    assert.equal(visible('over'), false);
    assert.equal(visible('title'), false);
    assert.equal(visible('hud'), true);
    assert.equal(el('score').textContent, '0');
    advance(64);
  });

  check('retry button clears old tower, keeps BEST, playable again (regression)', () => {
    advance(320);
    const cx1 = advanceUntil(() => {
      const c = sampleMovingCx();
      return c != null && Math.abs(c - VIEW_W / 2) <= 3 ? c : null;
    }, 5000);
    assert.ok(cx1 != null);
    tapCanvas();
    assert.ok(parseInt(el('score').textContent, 10) >= 1, 'tower built before retry test');
    advance(320);
    const cx2 = advanceUntil(() => {
      const c = sampleMovingCx();
      return c != null && Math.abs(c - VIEW_W / 2) > 185 ? c : null;
    }, 6000);
    assert.ok(cx2 != null);
    tapCanvas();
    assert.equal(visible('over'), true, 'game over before retry');
    const bestBefore = el('bestPill').textContent;
    advance(320);
    el('btnAgain').click();
    assert.equal(visible('over'), false, 'retry hides game-over card');
    assert.equal(el('score').textContent, '0', 'retry resets score');
    assert.equal(el('bestPill').textContent, bestBefore, 'retry keeps BEST');
    frameBlocks.length = 0;
    tickFrame();
    assert.ok(frameBlocks.length >= 1, 'new tower renders after retry');
    assert.ok(frameBlocks.every(b => b.w >= 100),
      'no narrow old-tower blocks after retry: ' + JSON.stringify(frameBlocks));
    assert.equal(rafQueue.length, 1, 'render loop still alive after retry');
    advance(320);
    const cx3 = advanceUntil(() => {
      const c = sampleMovingCx();
      return c != null && Math.abs(c - VIEW_W / 2) <= 3 ? c : null;
    }, 5000);
    assert.ok(cx3 != null, 'moving block slides after retry');
    tapCanvas();
    assert.ok(parseInt(el('score').textContent, 10) >= 1, 'playable after retry');
  });

  check('tiny-block draw guard present (negative radius froze canvas)', () => {
    assert.ok(html.includes('if (!(w > 0) || !(h > 0))'), 'roundRect guards non-positive size');
    assert.ok(html.includes('Math.max(0, Math.min(r, w / 2, h / 2))'), 'radius clamped >= 0');
    assert.ok(html.includes('try { update(dt); render(); }'), 'frame loop survives a bad frame');
  });

  check('hidden overlays cannot be blind-clicked (regression)', () => {
    assert.ok(html.includes('.hidden { display: none !important; visibility: hidden !important; pointer-events: none !important; }'),
      'hidden layer kills pointer events');
    assert.ok(html.includes('.hidden .btn, .hidden .icon-btn { pointer-events: none !important; }'),
      'hidden overlay buttons kill pointer events');
    assert.equal(el('btnAgain').disabled, true, 'retry disabled while game-over card hidden');
    assert.equal(el('btnStart').disabled, true, 'start disabled while title hidden');
    assert.equal(el('btnResume').disabled, true, 'resume disabled while pause hidden');
  });

  console.log('All ' + passed + ' smoke checks passed.');
}

try {
  main();
  process.exit(0);
} catch (err) {
  console.error('SMOKE TEST FAILED:', err && err.stack || err);
  process.exit(1);
}
