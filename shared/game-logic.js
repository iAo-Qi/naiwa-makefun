/**
 * Candle Clash — pure game logic.
 *
 * Framework-free, deterministic, no I/O. Shared by the Node tests and
 * (inlined) by the static demo. Prices may be raw USD numbers or i64
 * fixed-point values scaled by PRICE_SCALE; comparisons are scale-invariant.
 */

export const SIDE_SHORT = 0;
export const SIDE_LONG = 1;
export const WINNER_PUSH = 2;

export const PRICE_SCALE = 1_000_000;
export const POINTS_PER_TAP = 10;

export function toScaledPrice(usd) {
  return Math.round(usd * PRICE_SCALE);
}

export function fromScaledPrice(scaled) {
  return scaled / PRICE_SCALE;
}

/** 'LONG' | 'SHORT' | 'PUSH' — a push means no side wins. */
export function determineResult(startPrice, endPrice) {
  if (!Number.isFinite(startPrice) || !Number.isFinite(endPrice)) {
    throw new TypeError('prices must be finite numbers');
  }
  if (endPrice > startPrice) return 'LONG';
  if (endPrice < startPrice) return 'SHORT';
  return 'PUSH';
}

export function resultToCode(result) {
  if (result === 'LONG') return SIDE_LONG;
  if (result === 'SHORT') return SIDE_SHORT;
  return WINNER_PUSH;
}

/** Points for one player. Wrong side or a push earns zero. */
export function scorePlayer({ side, taps = 0 }, result) {
  if (!Number.isInteger(taps) || taps < 0) {
    throw new TypeError('taps must be a non-negative integer');
  }
  if (side !== SIDE_LONG && side !== SIDE_SHORT) return 0;
  if (result === 'PUSH') return 0;
  const winningSide = result === 'LONG' ? SIDE_LONG : SIDE_SHORT;
  return side === winningSide ? taps * POINTS_PER_TAP : 0;
}

/**
 * Anti-double-settle guard. Returns a NEW settled state, or `null` when the
 * round was already settled. Never mutates its input.
 */
export function settleRound(arena, endPrice) {
  if (!arena || typeof arena !== 'object') throw new TypeError('arena required');
  if (!Number.isFinite(endPrice)) throw new TypeError('endPrice must be finite');
  if (arena.settled === true) return null;
  const result = determineResult(arena.startPrice, endPrice);
  return {
    ...arena,
    endPrice,
    result,
    winner: resultToCode(result),
    settled: true,
  };
}

/** Stable leaderboard sort: points desc, taps desc, name asc. */
export function sortLeaderboard(entries) {
  if (!Array.isArray(entries)) throw new TypeError('entries must be an array');
  return [...entries].sort(
    (a, b) =>
      (b.points ?? 0) - (a.points ?? 0) ||
      (b.taps ?? 0) - (a.taps ?? 0) ||
      String(a.name ?? '').localeCompare(String(b.name ?? '')),
  );
}

/** Build a leaderboard from raw players + the resolved result. */
export function buildLeaderboard(players, result) {
  if (!Array.isArray(players)) throw new TypeError('players must be an array');
  return sortLeaderboard(
    players.map((p) => ({
      name: p.name,
      side: p.side,
      taps: p.taps ?? 0,
      points: scorePlayer(p, result),
    })),
  );
}

export function isRoundOver(nowMs, endMs) {
  return nowMs >= endMs;
}
