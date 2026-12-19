// Headless checks for the BELLWING flight model: node tests/engine.test.mjs
import assert from 'node:assert';
import {
  PAIRS, judgeCrossing, newFlight, stepFlight, flawlessScore, medalFor,
} from '../game/src/engine.js';

assert.equal(PAIRS.length, 18, 'eighteen pairs');
assert.equal(flawlessScore(), 9600, 'flawless flight pays 9,600');

// Opening: neutral launch (hold the 18-degree right trim at 16 m) rings both.
{
  const s = newFlight();
  s.phase = 'flying';
  let events = [];
  for (let i = 0; i < 80 && s.nextPair === 0; i++) {
    events = stepFlight(s, { roll: 0, climb: 0, rollCommanded: false }, 1 / 60);
  }
  assert.equal(s.bells, 2, 'opening chord rings both bells');
  assert.equal(events[0].verdict.kind, 'pure', 'opening chord is pure');
  assert.equal(s.score, 400, 'first pure chord pays 400');
}

// Tolerance boundaries per district, inclusive.
{
  const market = PAIRS[2]; // level 22 m, tolerance 2.0
  assert.equal(judgeCrossing(market, 24.0, 0, 0).kind, 'chord');
  assert.equal(judgeCrossing(market, 24.01, 0, 0).kind, 'miss');
  const crown = PAIRS[12]; // level 22 m over wall, tolerance 1.3
  assert.equal(judgeCrossing(crown, 23.3, 0, 0).kind, 'chord');
  assert.equal(judgeCrossing(crown, 23.31, 0, 0).kind, 'miss');
}

// Clearance: highest tip at 17 m clears a bridge, 1 cm higher strikes.
{
  const bridge = PAIRS[7]; // level 10 m under
  assert.equal(judgeCrossing(bridge, 17, 0, 0).strike, null);
  assert.match(judgeCrossing(bridge, 17.01, 0, 0).strike, /HIT BRIDGE/);
  const wall = PAIRS[9]; // right low, 22 m over
  assert.equal(judgeCrossing(wall, 18.79, 18, 0).strike, null, 'lowest tip just above 16 clears');
  assert.match(judgeCrossing(wall, 18.77, 18, 0).strike, /HIT FLOOD WALL/);
}

// Scoring: single 100, chord 300, pure +100, streak +50 each capped at 150.
{
  const level = PAIRS[2];
  assert.equal(judgeCrossing(level, 24, 18, 0).points, 100, 'one tip in range = single');
  assert.equal(judgeCrossing(level, 22, 0, 0).points, 400, 'pure chord, no streak');
  assert.equal(judgeCrossing(level, 22, 0, 1).points, 450);
  assert.equal(judgeCrossing(level, 22, 0, 9).points, 550, 'streak bonus caps at 150');
  assert.equal(judgeCrossing(level, 23.5, 0, 0).points, 300, 'plain chord inside tolerance');
}

// Medals at the quota edges.
assert.equal(medalFor(23), null);
assert.equal(medalFor(24), 'BRONZE');
assert.equal(medalFor(30), 'SILVER');
assert.equal(medalFor(36), 'GOLD');

// A scripted perfect pilot finishes with 36 bells at 30 and 60 fps alike.
for (const fps of [30, 60]) {
  const s = newFlight();
  s.phase = 'flying';
  const dt = 1 / fps;
  let guard = 0;
  while (s.phase === 'flying' && guard++ < fps * 90) {
    const pair = PAIRS[Math.min(s.nextPair, 17)];
    const wantBank = pair.low === 'left' ? -1 : pair.low === 'right' ? 1 : 0;
    const climb = Math.max(-1, Math.min(1, (pair.height - s.altitude) * 0.8));
    stepFlight(s, { roll: wantBank, climb, rollCommanded: true }, dt);
  }
  assert.equal(s.phase, 'finished', `finished at ${fps}fps`);
  assert.equal(s.bells, 36, `scripted pilot rings all 36 at ${fps}fps (got ${s.bells})`);
}

console.log('engine.test.mjs: all checks passed');
