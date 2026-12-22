// track-geometry.js — the Ember Isles circuit: a closed Catmull-Rom spline,
// sampled once into a centerline every other system measures itself against.
// Owns: centerline sampling, nearest-progress lookup, surface detection
// (asphalt / kerb / sand / water / the sandbar shortcut), item-box and
// boost-pad placement, and the seeded island decoration layout.

export const TRACK_HALF_WIDTH = 100; // asphalt half-width in world units
export const SAMPLE_COUNT = 720; // centerline samples around the whole lap
export const TOTAL_LAPS = 3;

// Control points of the island circuit, clockwise from the start/finish
// straight along the south shore. The north-east hairpin (points 5-7) is
// where the sandbar shortcut cuts across the lagoon.
const CONTROL_POINTS = [
  [1050, 1460], [1680, 1420], [2080, 1220], [2220, 880], [1980, 600],
  [2140, 330], [1780, 190], [1330, 330], [1080, 180], [700, 260],
  [430, 520], [640, 820], [380, 1080], [420, 1420],
];

// The sandbar: a rotated ellipse of packed sand bridging the hairpin.
// Drivable but slow — unless you cross it on a boost, when it is the
// fastest line on the island.
export const SANDBAR = { x: 1925, y: 405, rx: 300, ry: 135, angle: -0.72 };

// Item-box rows sit at these lap fractions; the last row is just before
// the finish line so a trailing kart always gets one final comeback roll.
export const ITEM_ROW_FRACTIONS = [0.16, 0.42, 0.68, 0.925];
export const BOOST_PAD_FRACTIONS = [0.30, 0.565, 0.84]; // chevron pads on the racing line

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function buildCenterline() {
  const pts = [];
  const n = CONTROL_POINTS.length;
  const perSegment = Math.floor(SAMPLE_COUNT / n);
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL_POINTS[(i - 1 + n) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    for (let j = 0; j < perSegment; j++) {
      pts.push(catmullRom(p0, p1, p2, p3, j / perSegment));
    }
  }
  while (pts.length < SAMPLE_COUNT) pts.push(pts[pts.length - 1].slice());
  return pts.slice(0, SAMPLE_COUNT).map(([x, y], i, all) => {
    const next = all[(i + 1) % SAMPLE_COUNT];
    const prev = all[(i - 1 + SAMPLE_COUNT) % SAMPLE_COUNT];
    const angle = Math.atan2(next[1] - prev[1], next[0] - prev[0]);
    return { x, y, angle, nx: -Math.sin(angle), ny: Math.cos(angle) };
  });
}

export const CENTERLINE = buildCenterline();

export function wrapIndex(i) {
  return ((i % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT;
}

// Point on the centerline at a (possibly fractional, possibly negative)
// progress value, offset sideways by `lateral` world units.
export function pointAtProgress(progress, lateral = 0) {
  const i = wrapIndex(Math.floor(progress));
  const frac = progress - Math.floor(progress);
  const a = CENTERLINE[i];
  const b = CENTERLINE[wrapIndex(i + 1)];
  const x = a.x + (b.x - a.x) * frac;
  const y = a.y + (b.y - a.y) * frac;
  return {
    x: x + a.nx * lateral,
    y: y + a.ny * lateral,
    angle: a.angle,
    nx: a.nx,
    ny: a.ny,
  };
}

// Nearest centerline sample to (x, y), searching a window around the
// kart's last known index so progress can never teleport across the
// island — but the window is wide enough to register the sandbar cut.
export function nearestProgress(x, y, hintIndex, windowSize = 110) {
  let best = hintIndex, bestDist2 = Infinity;
  for (let d = -windowSize; d <= windowSize; d++) {
    const i = wrapIndex(hintIndex + d);
    const p = CENTERLINE[i];
    const dx = x - p.x, dy = y - p.y;
    const dist2 = dx * dx + dy * dy;
    if (dist2 < bestDist2) { bestDist2 = dist2; best = i; }
  }
  const p = CENTERLINE[best];
  const lateral = (x - p.x) * p.nx + (y - p.y) * p.ny;
  return { index: best, lateral, distance: Math.sqrt(bestDist2) };
}

export function insideSandbar(x, y) {
  const dx = x - SANDBAR.x, dy = y - SANDBAR.y;
  const cos = Math.cos(-SANDBAR.angle), sin = Math.sin(-SANDBAR.angle);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return (lx * lx) / (SANDBAR.rx * SANDBAR.rx) + (ly * ly) / (SANDBAR.ry * SANDBAR.ry) <= 1;
}

// What is under a kart right now. Distance to the centerline decides
// asphalt/kerb/sand/water; the sandbar overrides its patch of lagoon.
export function surfaceAt(x, y, distanceToCenterline) {
  if (distanceToCenterline <= TRACK_HALF_WIDTH) return 'asphalt';
  if (insideSandbar(x, y)) return 'sandbar';
  if (distanceToCenterline <= TRACK_HALF_WIDTH + 18) return 'kerb';
  if (distanceToCenterline <= TRACK_HALF_WIDTH + 95) return 'sand';
  return 'water';
}

// Signed curvature ahead: how hard the road bends between two samples.
// AI drivers brake and drift from this; the renderer does not need it.
export function curvatureAhead(index, aheadSamples) {
  const a = CENTERLINE[wrapIndex(index)].angle;
  const b = CENTERLINE[wrapIndex(index + aheadSamples)].angle;
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

// Deterministic island dressing: palms, lanterns, rocks and beach
// umbrellas scattered off the racing surface with a seeded generator,
// so every race (and every screenshot) shows the same island.
export function buildDecorations() {
  let seed = 20261222;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const kinds = ['palm', 'palm', 'lantern', 'rock', 'umbrella', 'lantern'];
  const decor = [];
  let guard = 0;
  while (decor.length < 150 && guard++ < 4000) {
    const x = 60 + rand() * 2400;
    const y = 40 + rand() * 1620;
    let nearest = Infinity;
    for (let i = 0; i < SAMPLE_COUNT; i += 6) {
      const p = CENTERLINE[i];
      const d = Math.hypot(x - p.x, y - p.y);
      if (d < nearest) nearest = d;
    }
    if (nearest < TRACK_HALF_WIDTH + 55 || nearest > 430) continue;
    if (insideSandbar(x, y)) continue;
    decor.push({
      kind: kinds[Math.floor(rand() * kinds.length)],
      x, y,
      size: 0.8 + rand() * 0.7,
      hue: rand(),
      sway: rand() * Math.PI * 2,
    });
  }
  return decor;
}

// World bounds, for the minimap and the water backdrop.
export const WORLD = { minX: -80, minY: -60, maxX: 2580, maxY: 1760 };
