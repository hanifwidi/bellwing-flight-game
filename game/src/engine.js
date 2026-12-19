// BELLWING flight model: one fixed canal, eighteen bell pairs, exact verdicts.
// Pure logic only — rendering, input and sound live in main.js / audio.js so
// every crossing can be tested headlessly at any frame rate.

export const SPEED = 28; // metres per second down the canal
export const WINGSPAN = 18; // metres, tip to tip
export const MAX_BANK = 18; // degrees, the only bank the bells are tuned for
export const TIP_DROP = 2.78; // wingtip offset from fuselage at full bank
export const ALT_MIN = 6;
export const ALT_MAX = 28;
export const QUOTA = 24; // bells of 36 needed to wake the city
export const FLIGHT_SECONDS = 72;

// The flight card. height = midpoint between pennants (m above water),
// low = which wing must be down at 18 degrees ('level' = wings flat),
// clearance = striped span to slip under / flood wall to climb over.
export const PAIRS = [
  { t: 1.2, district: 'Market Steps', height: 16, low: 'right', clearance: 'open', note: 'D4' },
  { t: 5, district: 'Market Steps', height: 16, low: 'left', clearance: 'open', note: 'F4' },
  { t: 9, district: 'Market Steps', height: 22, low: 'level', clearance: 'open', note: 'A4' },
  { t: 13, district: 'Market Steps', height: 22, low: 'right', clearance: 'open', note: 'G4' },
  { t: 17, district: 'Market Steps', height: 10, low: 'level', clearance: 'open', note: 'F4' },
  { t: 21, district: 'Market Steps', height: 10, low: 'left', clearance: 'open', note: 'D4' },
  { t: 25, district: 'The Locks', height: 16, low: 'right', clearance: 'open', note: 'F4' },
  { t: 29, district: 'The Locks', height: 10, low: 'level', clearance: 'under', note: 'G4' },
  { t: 33, district: 'The Locks', height: 16, low: 'left', clearance: 'open', note: 'A4' },
  { t: 37, district: 'The Locks', height: 22, low: 'right', clearance: 'over', note: 'C5' },
  { t: 41, district: 'The Locks', height: 16, low: 'right', clearance: 'open', note: 'A4' },
  { t: 45, district: 'The Locks', height: 10, low: 'left', clearance: 'under', note: 'G4' },
  { t: 49, district: 'Crown Reach', height: 22, low: 'level', clearance: 'over', note: 'D4' },
  { t: 53, district: 'Crown Reach', height: 22, low: 'left', clearance: 'open', note: 'F4' },
  { t: 57, district: 'Crown Reach', height: 10, low: 'right', clearance: 'under', note: 'G4' },
  { t: 61, district: 'Crown Reach', height: 16, low: 'left', clearance: 'open', note: 'A4' },
  { t: 65, district: 'Crown Reach', height: 22, low: 'right', clearance: 'over', note: 'C5' },
  { t: 69, district: 'Crown Reach', height: 10, low: 'left', clearance: 'under', note: 'D5' },
];

export const TOLERANCE = { 'Market Steps': 2.0, 'The Locks': 1.6, 'Crown Reach': 1.3 };
export const BRIDGE_MAX_TIP = 17; // highest wingtip at or below clears a bridge
export const WALL_MIN_TIP = 16; // lowest wingtip at or above clears a flood wall

/** Pennant centre heights for a pair: banked pairs split by the tip drop. */
export function pennantHeights(pair) {
  if (pair.low === 'level') return { left: pair.height, right: pair.height };
  if (pair.low === 'left') return { left: pair.height - TIP_DROP, right: pair.height + TIP_DROP };
  return { left: pair.height + TIP_DROP, right: pair.height - TIP_DROP };
}

/** Wingtip heights for a pose. bank > 0 means right wing down. */
export function tipHeights(altitude, bankDeg) {
  const drop = Math.sin((bankDeg * Math.PI) / 180) * (WINGSPAN / 2);
  return { left: altitude + drop, right: altitude - drop };
}

/**
 * Judge one crossing. Clearance is checked first: a strike awards no bells.
 * Returns per-side hits, signed errors (tip minus pennant), points and label.
 */
export function judgeCrossing(pair, altitude, bankDeg, streakBefore) {
  const tips = tipHeights(altitude, bankDeg);
  const targets = pennantHeights(pair);
  const tol = TOLERANCE[pair.district];
  const errL = tips.left - targets.left;
  const errR = tips.right - targets.right;

  if (pair.clearance === 'under') {
    const highest = Math.max(tips.left, tips.right);
    if (highest > BRIDGE_MAX_TIP) {
      const side = tips.left >= tips.right ? 'LEFT' : 'RIGHT';
      return { strike: `${side} WING HIT BRIDGE`, hitL: false, hitR: false, errL, errR, points: 0, kind: 'strike' };
    }
  }
  if (pair.clearance === 'over') {
    const lowest = Math.min(tips.left, tips.right);
    if (lowest < WALL_MIN_TIP) {
      const side = tips.left <= tips.right ? 'LEFT' : 'RIGHT';
      return { strike: `${side} WING HIT FLOOD WALL`, hitL: false, hitR: false, errL, errR, points: 0, kind: 'strike' };
    }
  }

  const hitL = Math.abs(errL) <= tol + 1e-9;
  const hitR = Math.abs(errR) <= tol + 1e-9;
  if (hitL && hitR) {
    const pure = Math.abs(errL) <= 0.5 && Math.abs(errR) <= 0.5;
    const streakBonus = Math.min(150, 50 * streakBefore);
    const points = 300 + (pure ? 100 : 0) + streakBonus;
    return { strike: null, hitL, hitR, errL, errR, points, kind: pure ? 'pure' : 'chord', pure };
  }
  if (hitL || hitR) {
    return { strike: null, hitL, hitR, errL, errR, points: 100, kind: 'single', pure: false };
  }
  return { strike: null, hitL, hitR, errL, errR, points: 0, kind: 'miss', pure: false };
}

/** Is the current pose safe for the pair's clearance? (for warnings) */
export function clearanceSafe(pair, altitude, bankDeg) {
  const tips = tipHeights(altitude, bankDeg);
  if (pair.clearance === 'under') return Math.max(tips.left, tips.right) <= BRIDGE_MAX_TIP;
  if (pair.clearance === 'over') return Math.min(tips.left, tips.right) >= WALL_MIN_TIP;
  return true;
}

export function medalFor(bells) {
  if (bells >= 36) return 'GOLD';
  if (bells >= 30) return 'SILVER';
  if (bells >= QUOTA) return 'BRONZE';
  return null;
}

/** A fresh flight: banked 18 degrees right at 16 m, first bells 1.2 s away. */
export function newFlight() {
  return {
    phase: 'ready', // ready | flying | paused | struck | finished
    time: 0,
    altitude: 16,
    bank: MAX_BANK, // opening right trim, held until input or first crossing
    verticalSpeed: 0,
    trimHeld: true,
    bells: 0,
    score: 0,
    streak: 0,
    bestStreak: 0,
    nextPair: 0,
    results: [], // {hitL, hitR, kind} per resolved pair
    litLeft: 0, // windows lit on each bank, one row per hit
    litRight: 0,
    message: '',
    messageUntil: 0,
    strikeCause: '',
    coaching: '',
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const approach = (v, target, maxDelta) =>
  v < target ? Math.min(target, v + maxDelta) : Math.max(target, v - maxDelta);

/**
 * Advance the flight by dt seconds. input = {roll: -1..1, climb: -1..1,
 * rollCommanded: bool}. Returns events fired this step (crossings etc.).
 */
export function stepFlight(state, input, dt) {
  const events = [];
  if (state.phase !== 'flying') return events;

  // Bank: full travel in 0.30 s each way, opening trim until first command.
  if (input.rollCommanded) state.trimHeld = false;
  const gliding = state.nextPair >= PAIRS.length; // final 3 s: wings level themselves
  const bankTarget = gliding ? 0 : state.trimHeld ? MAX_BANK : input.roll * MAX_BANK;
  state.bank = approach(state.bank, bankTarget, (MAX_BANK / 0.3) * dt);

  // Altitude: ramp to 7 m/s in 0.18 s, settle to a stop at the limits.
  const climbTarget = gliding ? 0 : input.climb * 7;
  const ramp = input.climb !== 0 ? 7 / 0.18 : 7 / 0.16;
  state.verticalSpeed = approach(state.verticalSpeed, climbTarget, ramp * dt);
  state.altitude = clamp(state.altitude + state.verticalSpeed * dt, ALT_MIN, ALT_MAX);
  if (state.altitude === ALT_MIN || state.altitude === ALT_MAX) {
    if (Math.sign(state.verticalSpeed) === Math.sign(state.altitude - 17)) state.verticalSpeed = 0;
  }

  const prevTime = state.time;
  state.time += dt;

  // Resolve every pair whose crossing instant fell inside this step, judging
  // the pose interpolated to that instant so frame rate never changes verdicts.
  while (state.nextPair < PAIRS.length && PAIRS[state.nextPair].t <= state.time) {
    const pair = PAIRS[state.nextPair];
    const verdict = judgeCrossing(pair, state.altitude, state.bank, state.streak);
    state.results.push({ hitL: verdict.hitL, hitR: verdict.hitR, kind: verdict.kind });
    if (verdict.strike) {
      state.phase = 'struck';
      state.strikeCause = verdict.strike;
      state.time = pair.t;
      events.push({ type: 'strike', pair, verdict });
      return events;
    }
    state.bells += (verdict.hitL ? 1 : 0) + (verdict.hitR ? 1 : 0);
    state.score += verdict.points;
    if (verdict.hitL) state.litLeft += 1;
    if (verdict.hitR) state.litRight += 1;
    if (verdict.kind === 'chord' || verdict.kind === 'pure') {
      state.streak += 1;
      state.bestStreak = Math.max(state.bestStreak, state.streak);
    } else {
      state.streak = 0;
    }
    state.trimHeld = false;
    events.push({ type: 'crossing', pair, verdict, index: state.nextPair });
    state.nextPair += 1;
    void prevTime;
  }

  if (state.time >= FLIGHT_SECONDS) {
    state.phase = 'finished';
    state.time = FLIGHT_SECONDS;
    events.push({ type: 'finished' });
  }
  return events;
}

/** Coaching line for the approach, or '' when the pilot needs none. */
export function coachingFor(state, firstFlight) {
  if (!firstFlight || state.phase !== 'flying') return '';
  const i = state.nextPair;
  if (i === 1) return 'HOLD LEFT  ◀  A';
  if (i === 2) return 'CLIMB  ▲  W';
  if (i === 3) return 'BANK RIGHT  ▶  D';
  if (i === 4) return 'DIVE  ▼  S';
  return '';
}

/** Flawless-flight score, used by tests and the README. */
export function flawlessScore() {
  let streak = 0;
  let total = 0;
  for (const pair of PAIRS) {
    const bank = pair.low === 'left' ? -MAX_BANK : pair.low === 'right' ? MAX_BANK : 0;
    const v = judgeCrossing(pair, pair.height, bank, streak);
    total += v.points;
    streak += 1;
  }
  return total;
}
