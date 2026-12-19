import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SIDE_LONG,
  SIDE_SHORT,
  WINNER_PUSH,
  determineResult,
  resultToCode,
  scorePlayer,
  settleRound,
  sortLeaderboard,
  buildLeaderboard,
  isRoundOver,
  toScaledPrice,
  fromScaledPrice,
} from '../shared/game-logic.js';

test('determineResult: up / down / flat', () => {
  assert.equal(determineResult(150, 151), 'LONG');
  assert.equal(determineResult(150, 149), 'SHORT');
  assert.equal(determineResult(150, 150), 'PUSH');
});

test('determineResult is scale-invariant', () => {
  assert.equal(determineResult(toScaledPrice(150), toScaledPrice(151.5)), 'LONG');
  assert.equal(fromScaledPrice(150_500_000), 150.5);
});

test('determineResult rejects non-finite prices', () => {
  assert.throws(() => determineResult(NaN, 1), TypeError);
  assert.throws(() => determineResult(1, Infinity), TypeError);
});

test('resultToCode matches on-chain encoding', () => {
  assert.equal(resultToCode('LONG'), SIDE_LONG);
  assert.equal(resultToCode('SHORT'), SIDE_SHORT);
  assert.equal(resultToCode('PUSH'), WINNER_PUSH);
});

test('scorePlayer: correct side earns taps x 10, wrong side earns 0', () => {
  assert.equal(scorePlayer({ side: SIDE_LONG, taps: 7 }, 'LONG'), 70);
  assert.equal(scorePlayer({ side: SIDE_SHORT, taps: 7 }, 'LONG'), 0);
  assert.equal(scorePlayer({ side: SIDE_SHORT, taps: 3 }, 'SHORT'), 30);
});

test('scorePlayer: push earns nobody points', () => {
  assert.equal(scorePlayer({ side: SIDE_LONG, taps: 100 }, 'PUSH'), 0);
  assert.equal(scorePlayer({ side: SIDE_SHORT, taps: 100 }, 'PUSH'), 0);
});

test('scorePlayer: invalid side / taps', () => {
  assert.equal(scorePlayer({ side: 9, taps: 5 }, 'LONG'), 0);
  assert.throws(() => scorePlayer({ side: SIDE_LONG, taps: -1 }, 'LONG'), TypeError);
  assert.throws(() => scorePlayer({ side: SIDE_LONG, taps: 1.5 }, 'LONG'), TypeError);
});

test('settleRound resolves result and does not mutate input', () => {
  const arena = { startPrice: 100, settled: false, winner: WINNER_PUSH };
  const settled = settleRound(arena, 110);
  assert.equal(settled.settled, true);
  assert.equal(settled.result, 'LONG');
  assert.equal(settled.winner, SIDE_LONG);
  assert.equal(settled.endPrice, 110);
  assert.equal(arena.settled, false, 'input untouched');
});

test('settleRound rejects duplicate settlement', () => {
  const arena = { startPrice: 100, settled: false };
  const first = settleRound(arena, 90);
  assert.equal(first.result, 'SHORT');
  assert.equal(settleRound(first, 200), null, 'second settle rejected');
  assert.equal(settleRound(first, 90), null, 'same-price settle also rejected');
});

test('sortLeaderboard: points desc, taps desc, name asc', () => {
  const entries = [
    { name: 'b', points: 50, taps: 5 },
    { name: 'a', points: 50, taps: 5 },
    { name: 'c', points: 50, taps: 9 },
    { name: 'd', points: 10, taps: 99 },
  ];
  assert.deepEqual(
    sortLeaderboard(entries).map((e) => e.name),
    ['c', 'a', 'b', 'd'],
  );
});

test('sortLeaderboard does not mutate input', () => {
  const entries = [{ name: 'a', points: 1 }, { name: 'b', points: 2 }];
  sortLeaderboard(entries);
  assert.equal(entries[0].name, 'a');
});

test('buildLeaderboard scores players then ranks them', () => {
  const players = [
    { name: 'shorty', side: SIDE_SHORT, taps: 40 },
    { name: 'longer', side: SIDE_LONG, taps: 30 },
    { name: 'flat', side: SIDE_SHORT, taps: 100 },
  ];
  const board = buildLeaderboard(players, 'LONG');
  assert.deepEqual(board.map((p) => p.name), ['longer', 'flat', 'shorty']);
  assert.deepEqual(board.map((p) => p.points), [300, 0, 0]);
});

test('isRoundOver', () => {
  assert.equal(isRoundOver(10_000, 10_000), true);
  assert.equal(isRoundOver(9_999, 10_000), false);
});
