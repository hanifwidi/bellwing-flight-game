// BELLWING — fly a red seaplane through a flooded city at dawn and play its
// wake-up song by ringing two bells at once with your wingtips.
// Cockpit view, one fixed canal, eighteen bell pairs, 72 seconds.
// Controls: Space/click/tap launch · A/D or arrows bank · W/S climb/dive ·
// drag like a stick · Esc pause · M mute · R retry.

import {
  PAIRS, QUOTA, SPEED, MAX_BANK, TOLERANCE, newFlight, stepFlight,
  pennantHeights, tipHeights, clearanceSafe, medalFor, coachingFor,
} from './engine.js';
import { BellAudio } from './audio.js';

const W = 1280;
const H = 800;
const CX = W / 2;
const HORIZON = H * 0.42;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const audio = new BellAudio();

const params = new URLSearchParams(location.search);
const shot = params.get('shot');

let state = newFlight();
let firstFlight = true;
let settings = { reducedMotion: false, highContrast: false, invertY: false };
try {
  const saved = JSON.parse(localStorage.getItem('bellwing-settings') || 'null');
  if (saved) settings = { ...settings, ...saved };
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches && !saved) {
    settings.reducedMotion = true;
  }
} catch { /* storage blocked: play in memory */ }
let bestScore = 0;
try { bestScore = Number(localStorage.getItem('bellwing-best') || 0) || 0; } catch { bestScore = 0; }

function saveSettings() {
  try { localStorage.setItem('bellwing-settings', JSON.stringify(settings)); } catch { /* ignore */ }
}

// ---------------------------------------------------------------- input
const keys = new Set();
let drag = null; // {id, startX, startY, x, y}
let knockWarnedFor = -1;
let flash = null; // {text, until, good}
let particles = [];
let bellSwing = { left: 0, right: 0, until: 0 };
let resultAt = 0;

function currentInput() {
  let roll = 0;
  let climb = 0;
  let commanded = false;
  if (keys.has('left')) { roll -= 1; commanded = true; }
  if (keys.has('right')) { roll += 1; commanded = true; }
  if (keys.has('up')) climb += 1;
  if (keys.has('down')) climb -= 1;
  if (drag && roll === 0) {
    const radius = Math.max(44, Math.min(84, Math.min(W, H) * 0.14));
    const dx = (drag.x - drag.startX) / radius;
    if (Math.abs(dx) > 0.12) {
      commanded = true;
      roll = Math.abs(dx) >= 0.4 ? Math.sign(dx) : dx / 0.4;
      if (Math.abs(dx) < 0.25 && Math.abs(state.bank) < 2) roll = 0;
    }
  }
  if (drag && climb === 0) {
    const radius = Math.max(44, Math.min(84, Math.min(W, H) * 0.14));
    const dy = (drag.y - drag.startY) / radius;
    if (Math.abs(dy) > 0.12) climb = Math.max(-1, Math.min(1, -dy));
  }
  if (settings.invertY) climb = -climb;
  return { roll: Math.max(-1, Math.min(1, roll)), climb, rollCommanded: commanded };
}

function launch() {
  if (state.phase === 'ready') {
    state.phase = 'flying';
    audio.start();
    audio.setFlying(true, 0);
    statusEl.textContent = 'Flying. Ring both bells with your wingtips.';
  } else if (state.phase === 'paused') {
    state.phase = 'flying';
    audio.start();
    audio.setFlying(true, state.verticalSpeed);
  }
}

function retry() {
  const keepFirst = firstFlight && state.results.length === 0;
  audio.setFlying(false, 0);
  state = newFlight();
  state.phase = 'flying';
  audio.start();
  audio.setFlying(true, 0);
  firstFlight = keepFirst;
  flash = null;
  particles = [];
  knockWarnedFor = -1;
  keys.clear();
  drag = null;
  statusEl.textContent = 'Fresh flight. Space or click to fly.';
}

let pausedFrom = 'flying';
function togglePause() {
  if (state.phase === 'ready') { pausedFrom = 'ready'; state.phase = 'paused'; return; }
  if (state.phase === 'flying') { pausedFrom = 'flying';
    state.phase = 'paused';
    audio.setFlying(false, 0);
    audio.suspend();
  } else if (state.phase === 'paused') {
    if (pausedFrom === 'ready') state.phase = 'ready';
    else launch();
  }
}

const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
};

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (state.phase === 'finished' || state.phase === 'struck') retry();
    else launch();
    return;
  }
  if (e.code === 'Escape') { togglePause(); return; }
  if (e.code === 'KeyM') { audio.start(); audio.toggleMute(); return; }
  if (e.code === 'KeyR') { retry(); return; }
  if (e.code === 'KeyC' && state.phase === 'paused') {
    settings.highContrast = !settings.highContrast; saveSettings(); return;
  }
  if (e.code === 'KeyV' && state.phase === 'paused') {
    settings.reducedMotion = !settings.reducedMotion; saveSettings(); return;
  }
  const dir = KEYMAP[e.code];
  if (dir) {
    e.preventDefault();
    keys.add(dir);
    if (state.phase === 'ready') launch();
  }
});
window.addEventListener('keyup', (e) => {
  const dir = KEYMAP[e.code];
  if (dir) keys.delete(dir);
});

function toLogical(e) {
  const rect = canvas.getBoundingClientRect();
  const scale = Math.min(rect.width / W, rect.height / H);
  const ox = (rect.width - W * scale) / 2;
  const oy = (rect.height - H * scale) / 2;
  return { x: (e.clientX - rect.left - ox) / scale, y: (e.clientY - rect.top - oy) / scale };
}

canvas.addEventListener('pointerdown', (e) => {
  const p = toLogical(e);
  // Pause / sound latches on the canopy.
  if (p.x > W - 172 && p.x <= W - 96 && p.y >= 80 && p.y <= 138) { togglePause(); return; }
  if (p.x > W - 238 && p.x <= W - 186 && p.y >= 80 && p.y <= 138) { audio.start(); audio.toggleMute(); return; }
  if ((state.phase === 'finished' || state.phase === 'struck') && p.y > H * 0.62) { retry(); return; }
  if (state.phase === 'paused') { togglePause(); return; }
  if (state.phase === 'ready') launch();
  if (!drag) drag = { id: e.pointerId, startX: p.x, startY: p.y, x: p.x, y: p.y };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (drag && e.pointerId === drag.id) {
    const p = toLogical(e);
    drag.x = p.x;
    drag.y = p.y;
  }
});
const endDrag = (e) => { if (drag && e.pointerId === drag.id) drag = null; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.phase === 'flying') togglePause();
});
window.addEventListener('blur', () => {
  keys.clear();
  drag = null;
  if (state.phase === 'flying') togglePause();
});

// ---------------------------------------------------------------- events
function onEvents(events) {
  for (const ev of events) {
    if (ev.type === 'crossing') {
      const { pair, verdict } = ev;
      if (verdict.hitL) audio.bell(pair.note, 'left', false);
      if (verdict.hitR) audio.bell(pair.note, 'right', true);
      if (verdict.kind === 'pure') audio.shimmer(pair.note);
      if (verdict.kind === 'miss') audio.flutter();
      bellSwing = { left: verdict.hitL ? 1 : 0, right: verdict.hitR ? 1 : 0, until: performance.now() + 700 };
      const label = verdict.kind === 'pure' ? `PURE CHORD +${verdict.points}`
        : verdict.kind === 'chord' ? `CHORD +${verdict.points}`
        : verdict.kind === 'single' ? `SINGLE +${verdict.points} · ${missLabel(verdict)}`
        : missLabel(verdict);
      flash = { text: label, until: performance.now() + 700, good: verdict.points > 0 };
      spawnStreamers(verdict);
      statusEl.textContent = `${label}. ${state.bells} of 36 bells.`;
      if (ev.index >= 2) firstFlight = firstFlight && ev.index < 4 ? firstFlight : false;
    } else if (ev.type === 'strike') {
      audio.thud();
      audio.setFlying(false, 0);
      resultAt = performance.now();
      statusEl.textContent = `${state.strikeCause}. Press R to fly again.`;
    } else if (ev.type === 'finished') {
      audio.setFlying(false, 0);
      resultAt = performance.now();
      if (state.bells >= QUOTA) {
        audio.greatBell();
        if (state.score > bestScore) {
          bestScore = state.score;
          try { localStorage.setItem('bellwing-best', String(bestScore)); } catch { /* ignore */ }
        }
      }
      statusEl.textContent = `Flight over. ${state.bells} of 36 bells, score ${state.score}.`;
    }
  }
}

function missLabel(verdict) {
  const misses = [];
  if (!verdict.hitL) misses.push([Math.abs(verdict.errL), verdict.errL > 0 ? 'LEFT HIGH' : 'LEFT LOW']);
  if (!verdict.hitR) misses.push([Math.abs(verdict.errR), verdict.errR > 0 ? 'RIGHT HIGH' : 'RIGHT LOW']);
  if (!misses.length) return 'MISS';
  misses.sort((a, b) => b[0] - a[0]);
  return misses[0][1]; // teach the larger correction first
}

function spawnStreamers(verdict) {
  if (settings.reducedMotion) return;
  for (const side of ['left', 'right']) {
    if (!(side === 'left' ? verdict.hitL : verdict.hitR)) continue;
    const x = side === 'left' ? 150 : W - 150;
    for (let i = 0; i < 6; i++) {
      particles.push({
        x, y: HORIZON + 40, vx: (side === 'left' ? -1 : 1) * (60 + Math.random() * 140),
        vy: -40 - Math.random() * 90, life: 0.35, hue: i % 2 ? '#ffd166' : '#2ec4b6',
      });
    }
  }
}

// ---------------------------------------------------------------- drawing helpers
function poly(points, fill) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function roundRect(x, y, w, h, r, fill, stroke) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
}

function text(str, x, y, size, color, align = 'center', weight = 800, spacing = 0) {
  ctx.font = `${weight} ${size}px "Avenir Next", "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

// Deterministic pseudo-random from an integer seed (stable scenery).
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Perspective: a pair `d` metres ahead. Opening frame (d = 33.6) puts the
// ivory diamonds at 34% / 66% across and 42% down, bells near 25% / 75%.
function projectPair(pair, distance) {
  const d = Math.max(0, distance);
  const offset = 11373 / (d + 21.87);
  const ppm = 1330 / (d + 22); // pixels per metre of height
  const heights = pennantHeights(pair);
  const pitch = settings.reducedMotion ? 0 : -state.verticalSpeed * 2.2;
  const yFor = (hgt) => HORIZON - (hgt - state.altitude) * ppm + pitch;
  return {
    d,
    left: { x: CX - offset, y: yFor(heights.left) },
    right: { x: CX + offset, y: yFor(heights.right) },
    bellOffset: offset * 1.52 + 26,
    diamond: 1900 / (d + 22),
    bellH: 6100 / (d + 22),
    ppm,
    yMid: yFor(pair.height),
  };
}

// ---------------------------------------------------------------- world
function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, HORIZON + 160);
  g.addColorStop(0, '#2b3a67');
  g.addColorStop(0.45, '#7a6a9b');
  g.addColorStop(0.78, '#e8907c');
  g.addColorStop(1, '#ffd9a0');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Sun just behind the right skyline.
  const sun = ctx.createRadialGradient(950, 318, 8, 950, 318, 190);
  sun.addColorStop(0, 'rgba(255,244,200,0.95)');
  sun.addColorStop(0.25, 'rgba(255,205,130,0.55)');
  sun.addColorStop(1, 'rgba(255,180,110,0)');
  ctx.fillStyle = sun;
  ctx.fillRect(700, 80, 520, 460);
  ctx.beginPath();
  ctx.arc(950, 318, 34, 0, Math.PI * 2);
  ctx.fillStyle = '#fff3cf';
  ctx.fill();
  // Thin dawn clouds.
  ctx.fillStyle = 'rgba(255,220,200,0.35)';
  for (const [x, y, w] of [[210, 92, 300], [760, 64, 360], [430, 150, 240], [1020, 128, 280]]) {
    ctx.beginPath();
    ctx.ellipse(x, y, w / 2, 11, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawGreatTower() {
  // Far split stone tower with the colossal bell, framed between the diamonds.
  // It grows as the flight approaches: Crown Reach brings it close.
  const x = CX;
  const baseY = HORIZON + 26;
  const grow = 1 + (state.time / 72) * 0.85;
  ctx.save();
  ctx.translate(x, baseY);
  ctx.scale(grow, grow);
  ctx.translate(-x, -baseY);
  ctx.fillStyle = '#4a4365';
  poly([[x - 74, baseY], [x - 58, 150], [x - 20, 118], [x - 14, baseY]], '#554c72');
  poly([[x + 74, baseY], [x + 58, 150], [x + 20, 118], [x + 14, baseY]], '#3f3860');
  poly([[x - 62, 152], [x, 96], [x + 62, 152], [x + 40, 152], [x, 122], [x - 40, 152]], '#2e2a4a');
  // The great bell in the split.
  const swing = state.phase === 'finished' && state.bells >= QUOTA
    ? Math.sin(performance.now() / 420) * 0.16 : 0;
  ctx.save();
  ctx.translate(x, 168);
  ctx.rotate(swing);
  drawBellShape(0, 0, 54, '#c9973f', '#8a6420', true);
  ctx.restore();
  // Lit slit windows climbing the tower as bells ring.
  const lit = Math.min(10, Math.floor(state.bells / 3));
  for (let i = 0; i < 10; i++) {
    const y = baseY - 22 - i * 19;
    ctx.fillStyle = i < lit ? '#ffd166' : 'rgba(20,22,44,0.75)';
    ctx.fillRect(x - 52, y, 9, 12);
    ctx.fillRect(x + 43, y, 9, 12);
  }
  ctx.restore();
  if (state.time >= 49) { // Crown Reach golden mist
    const mist = ctx.createLinearGradient(0, 120, 0, HORIZON + 120);
    mist.addColorStop(0, 'rgba(255,205,120,0)');
    mist.addColorStop(1, 'rgba(255,205,120,0.28)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 120, W, HORIZON);
  }
}

function drawBellShape(x, y, h, brass, dark, glow) {
  // Flared brass bell hanging from y, total height h.
  const w = h * 0.78;
  if (glow) {
    const g = ctx.createRadialGradient(x, y + h * 0.5, 4, x, y + h * 0.5, h * 0.95);
    g.addColorStop(0, 'rgba(255,209,102,0.5)');
    g.addColorStop(1, 'rgba(255,209,102,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - h, y - h * 0.4, h * 2, h * 1.9);
  }
  ctx.fillStyle = dark;
  ctx.fillRect(x - w * 0.08, y - h * 0.16, w * 0.16, h * 0.18); // hanger
  const body = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
  body.addColorStop(0, dark);
  body.addColorStop(0.35, brass);
  body.addColorStop(0.55, '#ffe3a1');
  body.addColorStop(1, dark);
  ctx.beginPath();
  ctx.moveTo(x - w * 0.22, y);
  ctx.bezierCurveTo(x - w * 0.3, y + h * 0.34, x - w * 0.34, y + h * 0.55, x - w * 0.5, y + h * 0.86);
  ctx.lineTo(x + w * 0.5, y + h * 0.86);
  ctx.bezierCurveTo(x + w * 0.34, y + h * 0.55, x + w * 0.3, y + h * 0.34, x + w * 0.22, y);
  ctx.closePath();
  ctx.fillStyle = body;
  ctx.fill();
  ctx.fillStyle = dark;
  ctx.fillRect(x - w * 0.5, y + h * 0.86, w, h * 0.07); // lip
  ctx.beginPath(); // clapper
  ctx.arc(x, y + h * 0.99, h * 0.075, 0, Math.PI * 2);
  ctx.fillStyle = '#5c431a';
  ctx.fill();
}

function drawPennant(x, y, size, active, hit) {
  // Turquoise pennant cloth reaching inward, ivory diamond at its heart.
  const dir = x < CX ? 1 : -1;
  const cloth = active ? '#12b5a5' : '#5d7d84';
  poly([
    [x - dir * size * 1.7, y - size * 0.95],
    [x + dir * size * 1.15, y],
    [x - dir * size * 1.7, y + size * 0.95],
  ], cloth);
  poly([
    [x - dir * size * 1.7, y - size * 0.95],
    [x + dir * size * 1.15, y],
    [x - dir * size * 1.7, y - size * 0.2],
  ], active ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.08)');
  // Ivory diamond.
  ctx.beginPath();
  ctx.moveTo(x, y - size);
  ctx.lineTo(x + size * 0.72, y);
  ctx.lineTo(x, y + size);
  ctx.lineTo(x - size * 0.72, y);
  ctx.closePath();
  ctx.fillStyle = hit ? '#ffd166' : '#fff8e7';
  ctx.fill();
  ctx.strokeStyle = active ? '#0b6e63' : '#47616a';
  ctx.lineWidth = Math.max(2, size * 0.09);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, size * 0.2, 0, Math.PI * 2);
  ctx.fillStyle = hit ? '#b97e10' : '#e4572e';
  ctx.fill();
}

function drawBuildings(scroll, district) {
  // Rows of flooded-city blocks either side of the canal, near to far.
  const rows = 9;
  for (let i = rows - 1; i >= 0; i--) {
    const depth = i + (scroll % 1);
    const scale = 1 / (depth * 0.52 + 1.05);
    const baseY = HORIZON + 26 + scale * 340;
    const rand = rng(1000 + Math.floor(scroll) * 17 + i * 131);
    for (const side of [-1, 1]) {
      const canalHalf = 86 + (1 - scale) * 360;
      const bw = 170 * scale + 34;
      const bh = (150 + rand() * 160) * scale + 22;
      const x = CX + side * canalHalf + (side < 0 ? -bw : 0);
      const shade = district === 'The Locks' ? 0.72 : 1;
      const warm = side > 0; // sun catches the right bank
      const wall = warm
        ? `rgb(${Math.round(196 * shade)},${Math.round(116 * shade)},${Math.round(96 * shade)})`
        : `rgb(${Math.round(74 * shade)},${Math.round(82 * shade)},${Math.round(128 * shade)})`;
      ctx.fillStyle = wall;
      ctx.fillRect(x, baseY - bh, bw, bh);
      // Stepped roof.
      ctx.fillStyle = warm ? '#8a4a4e' : '#333c66';
      ctx.fillRect(x - 4, baseY - bh - 12 * scale, bw + 8, 14 * scale);
      ctx.fillRect(x + bw * 0.22, baseY - bh - 30 * scale, bw * 0.56, 20 * scale);
      // Windows: rows light up on the bank whose bell you rang.
      const litRows = side < 0 ? state.litLeft : state.litRight;
      const cols = 3;
      const winRows = 4;
      for (let r = 0; r < winRows; r++) {
        for (let c = 0; c < cols; c++) {
          const wx = x + bw * (0.16 + c * 0.3);
          const wy = baseY - bh + bh * (0.14 + r * 0.2);
          const lit = r < Math.min(winRows, Math.ceil(litRows / 3)) && rand() > 0.25;
          ctx.fillStyle = lit ? '#ffd166' : 'rgba(18,24,48,0.72)';
          ctx.fillRect(wx, wy, bw * 0.16, bh * 0.11);
        }
      }
      // Flooded ground floor: awning / laundry in Market Steps.
      if (district === 'Market Steps' && i < 6) {
        const aw = side < 0 ? '#e4572e' : '#2ec4b6';
        poly([
          [x + (side < 0 ? bw : 0), baseY - 46 * scale],
          [x + (side < 0 ? bw + 44 * scale : -44 * scale), baseY - 30 * scale],
          [x + (side < 0 ? bw : 0), baseY - 18 * scale],
        ], aw);
      }
    }
  }
}

function drawCanal(scroll) {
  // Water street converging to the tower, broken gold reflection to the nose.
  const g = ctx.createLinearGradient(0, HORIZON, 0, H);
  g.addColorStop(0, '#7fb2c9');
  g.addColorStop(0.35, '#3d7ea6');
  g.addColorStop(1, '#1d4e6e');
  poly([[CX - 62, HORIZON + 24], [CX + 62, HORIZON + 24], [CX + 560, H + 40], [CX - 560, H + 40]], g);
  poly([[CX - 92, HORIZON + 24], [CX - 62, HORIZON + 24], [CX - 560, H + 40], [CX - 700, H + 40]], '#4a4365');
  poly([[CX + 62, HORIZON + 24], [CX + 92, HORIZON + 24], [CX + 700, H + 40], [CX + 560, H + 40]], '#6e4a52');
  // Sun path.
  ctx.fillStyle = 'rgba(255,205,120,0.5)';
  const rand = rng(77);
  for (let i = 0; i < 26; i++) {
    const t = ((i / 26) + (scroll * 0.14) % (1 / 26)) % 1;
    const y = HORIZON + 30 + t * t * 430;
    const w = 14 + t * 190;
    const x = CX + 130 * (1 - t) + (rand() - 0.5) * 30 * t;
    ctx.globalAlpha = 0.25 + t * 0.5;
    ctx.fillRect(x - w / 2, y, w, 3 + t * 5);
  }
  ctx.globalAlpha = 1;
  // Moving glints + mooring posts rushing past.
  if (!settings.reducedMotion) {
    ctx.fillStyle = 'rgba(230,248,255,0.55)';
    for (let i = 0; i < 18; i++) {
      const t = ((i * 0.618 + scroll * 0.22) % 1);
      const y = HORIZON + 36 + t * t * 420;
      const spread = 50 + t * 430;
      const x = CX + Math.sin(i * 12.9898) * spread;
      ctx.fillRect(x, y, 10 + t * 46, 2.5);
    }
  }
  ctx.fillStyle = '#26304f';
  for (let i = 0; i < 5; i++) {
    const t = ((i / 5 + scroll * 0.3) % 1);
    const y = HORIZON + 60 + t * t * 400;
    const spread = 90 + t * 520;
    const ph = 16 + t * 90;
    ctx.fillRect(CX - spread, y - ph, 7 + t * 9, ph);
    ctx.fillRect(CX + spread, y - ph, 7 + t * 9, ph);
  }
}

function drawHazard(pair, proj) {
  if (pair.clearance === 'open' || proj.d > 130) return;
  const scale = 60 / (proj.d + 22);
  const yMid = proj.yMid;
  if (pair.clearance === 'under') {
    // Striped bridge beam across the canal; slip under it.
    const beamY = Math.max(148, yMid - 120 * scale - 46);
    const half = Math.min(560, 260 * scale + 200);
    ctx.fillStyle = '#2b2f4a';
    ctx.fillRect(CX - half, beamY, half * 2, 44 * scale + 18);
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = i % 2 ? '#f4b41a' : '#191c30';
      const x = CX - half + (i * half * 2) / 12;
      poly([[x, beamY + 44 * scale + 18], [x + half / 6, beamY + 44 * scale + 18],
        [x + half / 6 - 14 * scale, beamY], [x - 14 * scale, beamY]], ctx.fillStyle);
    }
    text('▼ UNDER ▼', CX, beamY + 22 * scale + 9, Math.max(15, 30 * scale), '#fff3cf');
  } else {
    // Flood wall with sluice gates; climb over the crest.
    const crestY = Math.min(560, yMid + 110 * scale + 36);
    const half = Math.min(580, 280 * scale + 210);
    ctx.fillStyle = '#3c4266';
    ctx.fillRect(CX - half, crestY, half * 2, H - crestY + 60);
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = i % 2 ? '#f4b41a' : '#191c30';
      const x = CX - half + (i * half * 2) / 12;
      poly([[x, crestY], [x + half / 6, crestY], [x + half / 6 - 14 * scale, crestY + 30 * scale + 12],
        [x - 14 * scale, crestY + 30 * scale + 12]], ctx.fillStyle);
    }
    ctx.fillStyle = 'rgba(160,220,240,0.5)';
    for (const gx of [-0.5, 0, 0.5]) ctx.fillRect(CX + gx * half - 16 * scale, crestY + 46 * scale, 32 * scale, 120 * scale);
    text('▲ OVER ▲', CX, crestY + 15 * scale + 6, Math.max(15, 28 * scale), '#191c30');
  }
}

function drawPair(pair, distance, active) {
  const proj = projectPair(pair, distance);
  if (distance < -4 || distance > 170) return proj;
  drawHazard(pair, proj);
  const swingNow = performance.now() < bellSwing.until;
  for (const side of ['left', 'right']) {
    const p = proj[side];
    const bellX = CX + (side === 'left' ? -proj.bellOffset : proj.bellOffset);
    const bellY = p.y - proj.bellH * 0.52;
    // Rope from a timber arm out over the canal.
    ctx.strokeStyle = active ? '#3a2c1c' : 'rgba(58,44,28,0.6)';
    ctx.lineWidth = Math.max(2, proj.bellH * 0.035);
    ctx.beginPath();
    ctx.moveTo(bellX + (side === 'left' ? -proj.bellH * 1.1 : proj.bellH * 1.1), bellY - proj.bellH * 0.42);
    ctx.lineTo(bellX, bellY - proj.bellH * 0.14);
    ctx.stroke();
    ctx.save();
    ctx.translate(bellX, bellY - proj.bellH * 0.14);
    if (active && swingNow && bellSwing[side]) ctx.rotate(Math.sin(performance.now() / 90) * 0.22);
    drawBellShape(0, proj.bellH * 0.14, proj.bellH,
      active ? '#d9a441' : '#8d7a52', active ? '#8a6420' : '#5d5138', active);
    ctx.restore();
    drawPennant(p.x, p.y, proj.diamond, active, false);
  }
  return proj;
}

function drawWorld(now) {
  drawSky();
  const district = PAIRS[Math.min(state.nextPair, PAIRS.length - 1)].district;
  const scroll = state.phase === 'ready' ? now / 9000 : state.time * (SPEED / 28);
  const rollVisual = settings.reducedMotion
    ? Math.max(-4, Math.min(4, state.bank)) : state.bank;
  ctx.save();
  ctx.translate(CX, HORIZON);
  ctx.rotate((-rollVisual * Math.PI) / 180);
  ctx.translate(-CX, -HORIZON);
  drawGreatTower();
  drawCanal(scroll);
  drawBuildings(scroll, district);
  // Second pair muted behind, next pair bright in front.
  const idx = state.nextPair;
  if (idx + 1 < PAIRS.length && state.phase !== 'finished') {
    drawPair(PAIRS[idx + 1], (PAIRS[idx + 1].t - state.time) * SPEED, false);
  }
  if (idx < PAIRS.length && state.phase !== 'finished') {
    drawPair(PAIRS[idx], (PAIRS[idx].t - state.time) * SPEED, true);
  }
  ctx.restore();
  // Particles (paper streamers off struck pennants).
  for (const p of particles) {
    ctx.fillStyle = p.hue;
    ctx.fillRect(p.x, p.y, 9, 4);
  }
}

// ---------------------------------------------------------------- cockpit
function drawDial(cx, cy, r, label) {
  ctx.beginPath();
  ctx.arc(cx, cy, r + 9, 0, Math.PI * 2);
  ctx.fillStyle = '#0d1122';
  ctx.fill();
  ctx.strokeStyle = '#b87333';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.4, r * 0.2, cx, cy, r);
  g.addColorStop(0, '#fdf6e0');
  g.addColorStop(1, '#e8dcc0');
  ctx.fillStyle = g;
  ctx.fill();
  text(label, cx, cy + r * 0.8, 14, '#5c4a2a', 'center', 800, 2);
}

function drawCockpit(now) {
  const ink = '#141a30';
  const copper = '#b87333';
  const settle = settings.reducedMotion ? 0 : Math.max(-3, Math.min(3, state.verticalSpeed * 0.5));

  // Wing roots with cream stripes entering from the lower corners.
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? -30 : W + 30;
    const x1 = side < 0 ? 330 : W - 330;
    poly([[x0, 528], [x1, 622 + settle], [x1, 696 + settle], [x0, 726]], '#c93b22');
    poly([[x0, 584], [x1, 656 + settle], [x1, 678 + settle], [x0, 636]], '#fff3d6');
    poly([[x0, 528], [x1, 622 + settle], [x1, 642 + settle], [x0, 566]], 'rgba(255,190,140,0.55)');
  }

  // Vermilion cowling tapering to a sunlit ridge at 50% / 63%.
  const noseY = H * 0.595 + settle;
  const cowl = ctx.createLinearGradient(CX - 210, 0, CX + 210, 0);
  cowl.addColorStop(0, '#8f2413');
  cowl.addColorStop(0.42, '#d9482b');
  cowl.addColorStop(0.5, '#ff8a5c');
  cowl.addColorStop(0.58, '#d9482b');
  cowl.addColorStop(1, '#7c1d0f');
  poly([[CX - 245, H], [CX - 72, noseY + 74], [CX, noseY], [CX + 72, noseY + 74], [CX + 245, H]], cowl);
  ctx.strokeStyle = 'rgba(255,220,180,0.8)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(CX, noseY + 4);
  ctx.lineTo(CX, H - 118);
  ctx.stroke();
  // Propeller blur arc over the nose while flying.
  if (state.phase === 'flying' || state.phase === 'ready') {
    ctx.save();
    ctx.translate(CX, noseY + 26);
    ctx.rotate(settings.reducedMotion ? 0.4 : now / 28);
    ctx.fillStyle = 'rgba(30,26,40,0.34)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 168, 17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(CX, noseY + 26, 17, 0, Math.PI * 2);
    ctx.fillStyle = '#2b2f4a';
    ctx.fill();
    ctx.strokeStyle = copper;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // Scalloped instrument hood, bottom 24%.
  ctx.beginPath();
  ctx.moveTo(-20, H + 20);
  ctx.lineTo(-20, H * 0.82);
  for (let i = 0; i < 6; i++) {
    const x = -20 + ((W + 40) / 6) * i;
    ctx.quadraticCurveTo(x + (W + 40) / 12, H * 0.735, x + (W + 40) / 6, H * 0.82);
  }
  ctx.lineTo(W + 20, H + 20);
  ctx.closePath();
  const hood = ctx.createLinearGradient(0, H * 0.72, 0, H);
  hood.addColorStop(0, '#232c4e');
  hood.addColorStop(0.25, ink);
  hood.addColorStop(1, '#090d1c');
  ctx.fillStyle = hood;
  ctx.fill();
  ctx.strokeStyle = copper;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Three round bezels rising above the hood.
  const dialY = H * 0.845;
  const altX = CX - 300;
  const horX = CX;
  const bellX = CX + 300;
  const R = 92;

  // Left dial: altitude needle + bug at next pair midpoint.
  drawDial(altX, dialY, R, 'ALTITUDE m');
  const pair = PAIRS[Math.min(state.nextPair, PAIRS.length - 1)];
  const altAngle = (v) => Math.PI * 0.75 + ((v - 0) / 32) * Math.PI * 1.5;
  for (let v = 0; v <= 32; v += 4) {
    const a = altAngle(v);
    const x1 = altX + Math.cos(a) * (R - 16);
    const y1 = dialY + Math.sin(a) * (R - 16);
    const x2 = altX + Math.cos(a) * (R - 4);
    const y2 = dialY + Math.sin(a) * (R - 4);
    ctx.strokeStyle = '#5c4a2a';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    if (v < 32) text(String(v), altX + Math.cos(a) * (R - 34), dialY + Math.sin(a) * (R - 34), 17, '#5c4a2a');
  }
  const bugA = altAngle(pair.height);
  poly([
    [altX + Math.cos(bugA) * (R - 2), dialY + Math.sin(bugA) * (R - 2)],
    [altX + Math.cos(bugA + 0.16) * (R - 22), dialY + Math.sin(bugA + 0.16) * (R - 22)],
    [altX + Math.cos(bugA - 0.16) * (R - 22), dialY + Math.sin(bugA - 0.16) * (R - 22)],
  ], '#12b5a5');
  const na = altAngle(state.altitude);
  ctx.strokeStyle = '#c93b22';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(altX - Math.cos(na) * 18, dialY - Math.sin(na) * 18);
  ctx.lineTo(altX + Math.cos(na) * (R - 20), dialY + Math.sin(na) * (R - 20));
  ctx.stroke();
  text(`${Math.round(state.altitude)} m`, altX, dialY + 30, 30, '#1d2440');

  // Centre dial: artificial horizon mirroring bank + pitch.
  drawDial(horX, dialY, R + 8, 'BANK');
  ctx.save();
  ctx.beginPath();
  ctx.arc(horX, dialY, R - 2, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(horX, dialY);
  ctx.rotate((-state.bank * Math.PI) / 180);
  const pitchPx = settings.reducedMotion ? 0 : state.verticalSpeed * 3;
  ctx.fillStyle = '#7ec8e3';
  ctx.fillRect(-R - 10, -R - 10 + pitchPx, (R + 10) * 2, R + 10);
  ctx.fillStyle = '#c98a4b';
  ctx.fillRect(-R - 10, pitchPx, (R + 10) * 2, R + 10);
  ctx.fillStyle = '#fff8e7';
  ctx.fillRect(-R - 10, pitchPx - 2, (R + 10) * 2, 4);
  ctx.restore();
  // Fixed cream aircraft + 18-degree stops.
  ctx.strokeStyle = '#fff8e7';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(horX - 52, dialY); ctx.lineTo(horX - 14, dialY);
  ctx.moveTo(horX + 14, dialY); ctx.lineTo(horX + 52, dialY);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(horX, dialY, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#e4572e';
  ctx.fill();
  for (const deg of [-MAX_BANK, 0, MAX_BANK]) {
    const a = (-90 + deg) * Math.PI / 180;
    ctx.strokeStyle = deg === 0 ? '#5c4a2a' : '#c93b22';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(horX + Math.cos(a) * (R - 14), dialY + Math.sin(a) * (R - 14));
    ctx.lineTo(horX + Math.cos(a) * (R + 2), dialY + Math.sin(a) * (R + 2));
    ctx.stroke();
  }
  text(`${Math.abs(Math.round(state.bank))}°${state.bank > 1 ? ' R' : state.bank < -1 ? ' L' : ''}`,
    horX, dialY + 44, 26, '#1d2440');

  // Right dial: bell count with bold tick at the 24 quota.
  drawDial(bellX, dialY, R, 'BELLS / 36');
  const bellAngle = (v) => Math.PI * 0.75 + (v / 36) * Math.PI * 1.5;
  ctx.strokeStyle = '#d9c9a3';
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.arc(bellX, dialY, R - 18, bellAngle(0), bellAngle(36));
  ctx.stroke();
  ctx.strokeStyle = '#12b5a5';
  ctx.beginPath();
  ctx.arc(bellX, dialY, R - 18, bellAngle(0), bellAngle(Math.max(0.01, state.bells)));
  ctx.stroke();
  const qa = bellAngle(QUOTA);
  ctx.strokeStyle = '#c93b22';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(bellX + Math.cos(qa) * (R - 34), dialY + Math.sin(qa) * (R - 34));
  ctx.lineTo(bellX + Math.cos(qa) * (R - 2), dialY + Math.sin(qa) * (R - 2));
  ctx.stroke();
  text('24', bellX + Math.cos(qa) * (R - 44), dialY + Math.sin(qa) * (R - 44) - 14, 18, '#c93b22');
  text(String(state.bells).padStart(2, '0'), bellX, dialY - 14, 54, '#1d2440');
  text(state.bells >= QUOTA ? 'CITY WAKING!' : `${Math.max(0, QUOTA - state.bells)} TO WAKE`,
    bellX, dialY + 34, 17, state.bells >= QUOTA ? '#0b6e63' : '#5c4a2a');

  // Side counters: pair number left, score + streak right.
  roundRect(36, H - 108, 196, 76, 14, 'rgba(13,17,34,0.88)', copper);
  text(`PAIR ${Math.min(state.nextPair + 1, 18)} / 18`, 134, H - 84, 27, '#fff3d6');
  text(pair.district.toUpperCase(), 134, H - 52, 16, '#9fb4d8', 'center', 700, 1);
  roundRect(W - 232, H - 108, 196, 76, 14, 'rgba(13,17,34,0.88)', copper);
  text(`${state.score}`, W - 134, H - 84, 32, '#ffd166');
  text(state.streak > 1 ? `CHORD STREAK ×${state.streak}` : 'SCORE', W - 134, H - 52, 16, '#9fb4d8', 'center', 700, 1);

  // Canopy bow + tapered struts with bright bevels and rivets.
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.moveTo(-30, -30);
  ctx.lineTo(W + 30, -30);
  ctx.lineTo(W + 30, 26);
  ctx.quadraticCurveTo(CX, 74, -30, 26);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = copper;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-30, 26);
  ctx.quadraticCurveTo(CX, 74, W + 30, 26);
  ctx.stroke();
  for (const side of [-1, 1]) {
    const topX = CX + side * W * 0.29;
    const botX = side < 0 ? -14 : W + 14;
    poly([[topX - side * 26, 18], [topX + side * 30, 18], [botX + side * 34, H * 0.72], [botX - side * 6, H * 0.72]], ink);
    ctx.strokeStyle = '#e8a06a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(topX - side * 26, 20);
    ctx.lineTo(botX - side * 6, H * 0.72);
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      const t = 0.22 + i * 0.3;
      const x = topX + (botX - topX) * t;
      const y = 30 + (H * 0.72 - 30) * t;
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#d9a441';
      ctx.fill();
      ctx.strokeStyle = '#7c5a14';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

function drawSight() {
  if (state.phase === 'finished' || state.phase === 'struck') return;
  const pair = PAIRS[Math.min(state.nextPair, PAIRS.length - 1)];
  const heights = pennantHeights(pair);
  const tips = tipHeights(state.altitude, state.bank);
  const tol = TOLERANCE[pair.district];
  const y = H * 0.55;
  const socketDx = W * 0.09;
  // Ivory bar above the cowling.
  roundRect(CX - socketDx - 34, y - 7, socketDx * 2 + 68, 14, 7,
    settings.highContrast ? 'rgba(10,12,26,0.92)' : 'rgba(255,248,231,0.9)');
  for (const side of ['left', 'right']) {
    const sx = CX + (side === 'left' ? -socketDx : socketDx);
    const err = heights[side] - tips[side]; // + means raise this wing
    const dy = Math.max(-56, Math.min(56, -err * 8));
    const matched = Math.abs(err) <= tol;
    const pure = Math.abs(err) <= 0.5;
    // Tolerance band at the socket.
    ctx.strokeStyle = matched ? '#12b5a5' : 'rgba(255,248,231,0.85)';
    ctx.lineWidth = settings.highContrast ? 5 : 3;
    ctx.strokeRect(sx - 17, y - tol * 8, 34, tol * 16);
    // Hollow socket.
    ctx.beginPath();
    ctx.arc(sx, y, 10, 0, Math.PI * 2);
    ctx.strokeStyle = '#141a30';
    ctx.lineWidth = 3;
    ctx.stroke();
    // Moving diamond reading.
    const size = settings.highContrast ? 21 : 17;
    ctx.beginPath();
    ctx.moveTo(sx, y + dy - size);
    ctx.lineTo(sx + size * 0.72, y + dy);
    ctx.lineTo(sx, y + dy + size);
    ctx.lineTo(sx - size * 0.72, y + dy);
    ctx.closePath();
    ctx.fillStyle = matched ? '#ffd166' : 'rgba(255,248,231,0.92)';
    ctx.fill();
    ctx.strokeStyle = matched ? '#b97e10' : '#141a30';
    ctx.lineWidth = 3;
    ctx.stroke();
    if (pure) text('★', sx, y + dy, 15, '#b97e10');
    if (Math.abs(err) > 7) text(err > 0 ? '▲' : '▼', sx, y + dy + (err > 0 ? -30 : 30), 18, '#ffd166');
  }
  // Hazard warning above the sight for the whole approach.
  if (pair.clearance !== 'open' && state.phase === 'flying') {
    const safe = clearanceSafe(pair, state.altitude, state.bank);
    const label = pair.clearance === 'under' ? '▼ UNDER THE BRIDGE' : '▲ OVER THE WALL';
    roundRect(CX - 150, y - 108, 300, 42, 12, safe ? 'rgba(11,110,99,0.92)' : 'rgba(163,32,18,0.94)');
    text(`${label} ${safe ? '✓' : '⚠'}`, CX, y - 87, 21, '#fff8e7');
  }
}

function drawHud(now) {
  // Altitude / speed / heading chips — the flight instruments, always lit.
  const heading = Math.round(90 + state.bank * 0.4);
  const speedKmh = state.phase === 'ready' ? 101 : Math.round(SPEED * 3.6 - state.verticalSpeed * 1.5);
  const chips = [
    [`ALT${Math.round(state.altitude)}m`,116],
    [`SPD${speedKmh}km/h`,148],
    [`HDG${String(heading).padStart(3,'0')}°`,124],
  ];
  let x = 60;
  for (const [label, w] of chips) {
    roundRect(x, 86, w, 46, 12, 'rgba(13,17,34,0.82)', 'rgba(184,115,51,0.9)');
    text(label, x + w / 2, 110, 21, '#fff3d6');
    x += w + 10;
  }
  // Sound + pause latches, top right.
  roundRect(W - 238, 86, 52, 46, 12, 'rgba(13,17,34,0.82)', 'rgba(184,115,51,0.9)');
  text(audio.muted ? '✕♪' : '♪', W - 212, 110, 26, '#fff3d6');
  roundRect(W - 172, 86, 76, 46, 12, 'rgba(13,17,34,0.82)', 'rgba(184,115,51,0.9)');
  text(state.phase === 'paused' ? '▶' : '❚❚', W - 134, 110, 24, '#fff3d6');

  // Lit plate: the quota, and the starter / result line under it.
  roundRect(CX - 158, 82, 316, 58, 16, 'rgba(13,17,34,0.88)', '#d9a441');
  text(`🔔 RING ${QUOTA} OF 36 🔔`, CX, 112, 27, '#ffd166', 'center', 900, 1);
  if (flash && now < flash.until) {
    roundRect(CX - 210, 150, 420, 50, 14, flash.good ? 'rgba(11,110,99,0.94)' : 'rgba(90,40,60,0.94)');
    text(flash.text, CX, 176, 28, '#fff8e7');
  } else if (state.phase === 'ready') {
    const pulse = 0.75 + Math.sin(now / 320) * 0.25;
    ctx.globalAlpha = pulse;
    roundRect(CX - 240, 150, 480, 52, 14, 'rgba(201,59,34,0.95)');
    text('SPACE / CLICK TO FLY', CX, 177, 30, '#fff8e7', 'center', 900, 1);
    ctx.globalAlpha = 1;
    text('A/D bank · W/S climb & dive · ring both bells with your wingtips',
      CX, 228, 19, '#fff3d6');
  }
  const coach = coachingFor(state, firstFlight);
  if (coach && state.phase === 'flying') {
    roundRect(CX - 170, 208, 340, 48, 14, 'rgba(13,17,34,0.85)', '#12b5a5');
    text(coach, CX, 233, 27, '#a7f3ea');
  }
  // District + time strip, top-left under chips.
  const pair = PAIRS[Math.min(state.nextPair, PAIRS.length - 1)];
  roundRect(60, 140, 348, 30, 9, 'rgba(13,17,34,0.72)');
  text(`${pair.district.toUpperCase()} · ${Math.max(0, 72 - state.time).toFixed(0)}s TO THE GREAT BELL`,
    72, 156, 15, 'rgba(255,243,214,0.95)', 'left', 700, 1);
}

function drawResultStrip(cx, cy) {
  // 18-pair strip: filled diamonds for hits, hollow for missed sides.
  for (let i = 0; i < 18; i++) {
    const x = cx - 17 * 21 + i * 42;
    const res = state.results[i];
    for (const [side, dy] of [['hitL', -13], ['hitR', 13]]) {
      ctx.beginPath();
      ctx.moveTo(x, cy + dy - 10);
      ctx.lineTo(x + 8, cy + dy);
      ctx.lineTo(x, cy + dy + 10);
      ctx.lineTo(x - 8, cy + dy);
      ctx.closePath();
      if (res && res[side]) { ctx.fillStyle = '#ffd166'; ctx.fill(); }
      else { ctx.strokeStyle = 'rgba(255,248,231,0.75)'; ctx.lineWidth = 2; ctx.stroke(); }
    }
  }
}

function drawOverlay(now) {
  if (state.phase === 'paused') {
    ctx.fillStyle = 'rgba(10,13,28,0.72)';
    ctx.fillRect(0, 0, W, H);
    roundRect(CX - 320, 190, 640, 420, 24, 'rgba(19,25,48,0.97)', '#b87333');
    text('BELLWING', CX, 252, 54, '#ffd166', 'center', 900, 4);
    text('Ring both bells with your wingtips. 24 of 36 wakes the city.', CX, 300, 21, '#fff3d6');
    const lines = [
      'A / D or ← → — bank 18°      W / S or ↑ ↓ — climb & dive',
      'Drag anywhere like a stick · Esc pause · M mute · R retry',
      `C — high contrast: ${settings.highContrast ? 'ON' : 'OFF'}      V — reduced motion: ${settings.reducedMotion ? 'ON' : 'OFF'}`,
      `Best winning score: ${bestScore || '—'}`,
    ];
    lines.forEach((line, i) => text(line, CX, 356 + i * 44, 20, '#c9d6f2'));
    roundRect(CX - 170, 540, 340, 56, 16, '#c93b22');
    text('▶  RESUME  (Esc)', CX, 569, 27, '#fff8e7');
    return;
  }
  if (state.phase !== 'finished' && state.phase !== 'struck') return;
  const won = state.phase === 'finished' && state.bells >= QUOTA;
  ctx.fillStyle = won ? 'rgba(24,20,8,0.45)' : 'rgba(10,13,28,0.62)';
  ctx.fillRect(0, 0, W, H);
  roundRect(CX - 380, 128, 760, 470, 26, 'rgba(19,25,48,0.96)', won ? '#ffd166' : '#b87333');
  if (state.phase === 'struck') {
    text('💥 ' + state.strikeCause, CX, 196, 40, '#ff9d7a', 'center', 900, 1);
    text('The canal keeps its song… this time.', CX, 242, 22, '#fff3d6');
  } else if (won) {
    text(`🔔 THE CITY WAKES! 🔔`, CX, 192, 46, '#ffd166', 'center', 900, 1);
    text(`${medalFor(state.bells)} — the great bell answers your song`, CX, 240, 24, '#fff3d6');
  } else {
    text('THE TOWER STAYS SILENT', CX, 196, 42, '#c9d6f2', 'center', 900, 1);
    text(`${QUOTA - state.bells} more bell${QUOTA - state.bells === 1 ? '' : 's'} would have woken the city`, CX, 242, 22, '#fff3d6');
  }
  text(`${state.bells} / 36 BELLS`, CX - 190, 312, 40, '#ffd166');
  text(`${state.score} PTS`, CX + 190, 312, 40, '#a7f3ea');
  text(`longest chord streak ×${state.bestStreak}   ·   best winning score ${bestScore || '—'}`,
    CX, 356, 20, '#c9d6f2');
  drawResultStrip(CX, 416);
  text('each pair: upper diamond = left bell · lower = right bell', CX, 462, 16, '#8fa3c8');
  const pulse = 0.85 + Math.sin(now / 300) * 0.15;
  ctx.globalAlpha = pulse;
  roundRect(CX - 190, 496, 380, 62, 18, '#c93b22');
  text('↻  FLY AGAIN  (R)', CX, 528, 30, '#fff8e7', 'center', 900, 1);
  ctx.globalAlpha = 1;
  void resultAt;
}

// ---------------------------------------------------------------- main loop
function resize() {
  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', resize);
resize();

let lastNow = performance.now();
let accumulator = 0;
const STEP = 1 / 60;

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - lastNow) / 1000;
  lastNow = now;
  if (dt > 0.25 && state.phase === 'flying' && !shot) {
    togglePause(); // a long stall pauses instead of jumping past a target
    dt = 0;
  }
  dt = Math.min(dt, 0.1);
  if (state.phase === 'flying' && !shot) {
    accumulator += dt;
    while (accumulator >= STEP) {
      const events = stepFlight(state, currentInput(), STEP);
      onEvents(events);
      accumulator -= STEP;
      if (state.phase !== 'flying') { accumulator = 0; break; }
    }
    audio.setFlying(state.phase === 'flying', state.verticalSpeed);
    // Clearance knock warning 1.5 s before an unsafe crossing.
    const idx = state.nextPair;
    if (idx < PAIRS.length) {
      const pair = PAIRS[idx];
      const until = pair.t - state.time;
      if (pair.clearance !== 'open' && until <= 1.5 && until > 0 && knockWarnedFor !== idx
        && !clearanceSafe(pair, state.altitude, state.bank)) {
        audio.knock();
        knockWarnedFor = idx;
      }
    }
  }
  // Particles.
  particles = particles.filter((p) => (p.life -= dt) > 0);
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; }

  // Fit the 1280x800 stage into the window, letterboxed.
  const scale = Math.min(canvas.width / W, canvas.height / H);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#10182e';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale,
    (canvas.width - W * scale) / 2, (canvas.height - H * scale) / 2);
  drawWorld(now);
  drawCockpit(now);
  drawSight();
  drawHud(now);
  drawOverlay(now);
  if (drag && state.phase === 'flying') {
    ctx.strokeStyle = 'rgba(255,248,231,0.7)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(drag.startX, drag.startY, 44, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(drag.x, drag.y, 14, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,209,102,0.9)';
    ctx.fill();
  }
}

// ---------------------------------------------------------------- screenshot staging
// ?shot=cover|flight|locks|victory renders a real, deterministic game state
// for the entry screenshots (same code paths as live play).
// Deterministic autopilot flight for screenshots: every staged state is
// genuinely flown through stepFlight, so bells/score/streak/results always
// agree with the engine. Two pairs are deliberately flown as singles.
function simulateFlight(untilTime, singlePairs = []) {
  const s = newFlight();
  s.phase = 'flying';
  let lastEvent = null;
  while (s.phase === 'flying' && s.time < untilTime) {
    const pair = PAIRS[Math.min(s.nextPair, PAIRS.length - 1)];
    let wantBank = pair.low === 'left' ? -1 : pair.low === 'right' ? 1 : 0;
    let aimAlt = pair.height;
    if (singlePairs.includes(s.nextPair)) {
      // Deliberate single: half bank + offset altitude rings one tip only.
      wantBank *= 0.5;
      aimAlt = pair.height + (pair.low === 'right' ? 1.37 : -1.37);
    }
    const climb = Math.max(-1, Math.min(1, (aimAlt - s.altitude) * 0.9 - s.verticalSpeed * 0.12));
    const events = stepFlight(s, { roll: wantBank, climb, rollCommanded: s.time > 1.2 }, 1 / 60);
    for (const ev of events) if (ev.type === 'crossing') lastEvent = ev;
  }
  return { s, lastEvent };
}

function stageShot(name) {
  if (name === 'cover') {
    state = newFlight(); // banked 18° right, 16 m, first bells 1.2 s away
  } else if (name === 'flight') {
    // On final approach to pair 6, wingtips lined up on both diamonds.
    state = simulateFlight(20.55).s;
  } else if (name === 'locks') {
    state = simulateFlight(28.25).s; // slipping under the first striped bridge
  } else if (name === 'victory') {
    const { s } = simulateFlight(72, [9, 14]); // two singles, sixteen chords
    state = s;
    bestScore = Math.max(bestScore, state.score);
  }
  console.log('staged', name, state.bells, state.score, state.bestStreak, state.phase);
}

if (shot) stageShot(shot);
requestAnimationFrame(frame);
