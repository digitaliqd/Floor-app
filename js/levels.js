// Re-base saved trade levels on the live price. Pure, so it is tested on its own.
//
// Phoenix orders fill at market, so the entry is always the live price. Levels saved from an
// earlier visit are kept only while they still make sense at that price; otherwise the user's
// own stop distance (in %) and reward:risk are carried over to the new price, falling back to
// a 3% stop and a 2R target.

const MAX_ENTRY_DRIFT = 0.05; // saved entry more than 5% from live: the levels are from another price
const MAX_STOP_DIST = 0.30;   // a stop further than 30% away is not a sizing stop
const MIN_STOP_DIST = 0.001;  // closer than 0.1% is noise
export const DEFAULT_STOP = 0.03;
export const DEFAULT_R = 2;

const pos = (v) => { const x = typeof v === 'number' ? v : parseFloat(v); return Number.isFinite(x) && x > 0 ? x : null; };
const blank = (v) => v == null || v === '';

/**
 * @param {{entry:any, stop:any, tp:any, side:'long'|'short'}} saved
 * @param {number} live  live price, > 0
 * @returns {{entry:number, stop:number, tp:number|null, kept:boolean, stopPct:number, r:number|null}}
 *   tp is null when the user had cleared the target (it stays cleared).
 */
export function rebaseLevels(saved, live) {
  const p = pos(live); if (!p) throw new Error('live price must be positive');
  const long = saved.side !== 'short';
  const E = pos(saved.entry), st = pos(saved.stop), tp = pos(saved.tp);
  const tpCleared = blank(saved.tp);
  const losing = (s, ref) => (long ? s < ref : s > ref);
  const winning = (t, ref) => (long ? t > ref : t < ref);

  // 1) still valid at the live price: keep the user's stop and target, entry moves to live
  const near = E != null && Math.abs(E - p) / p <= MAX_ENTRY_DRIFT;
  const dLive = st != null ? Math.abs(p - st) / p : null;
  const stopOk = st != null && losing(st, p) && dLive >= MIN_STOP_DIST && dLive <= MAX_STOP_DIST;
  const tpOk = tpCleared || (tp != null && winning(tp, p));
  if (near && stopOk && tpOk) {
    const r = tpCleared ? null : Math.abs(tp - p) / Math.abs(p - st);
    return { entry: p, stop: st, tp: tpCleared ? null : tp, kept: true, stopPct: dLive, r };
  }

  // 2) re-base: carry the user's stop distance and reward:risk if they were sensible
  let d = DEFAULT_STOP, r = DEFAULT_R;
  if (E != null && st != null && losing(st, E)) {
    const dd = Math.abs(E - st) / E;
    if (dd >= MIN_STOP_DIST && dd <= MAX_STOP_DIST) {
      d = dd;
      if (tp != null && winning(tp, E)) { const rr = Math.abs(tp - E) / Math.abs(E - st); if (rr >= 0.5 && rr <= 20) r = rr; }
    }
  }
  const stop = long ? p * (1 - d) : p * (1 + d);
  const target = tpCleared ? null : (long ? p * (1 + d * r) : p * (1 - d * r));
  return { entry: p, stop, tp: target, kept: false, stopPct: d, r: tpCleared ? null : r };
}
