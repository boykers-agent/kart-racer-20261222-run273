// kart-physics.js — how a kart moves: arcade velocity with lateral grip,
// drift-charged boosts, surface drag, spins that happen exactly once per
// hit, and kart-to-kart body contact. Pure simulation, no drawing.

import { CENTERLINE, nearestProgress, surfaceAt, wrapIndex, SAMPLE_COUNT } from './track-geometry.js';

export const KART_RADIUS = 24;
const ENGINE_ACCEL = 340; // world units / s^2
const BASE_TOP_SPEED = 405; // on asphalt, no boost
const BOOST_TOP_SPEED = 585;
const REVERSE_TOP_SPEED = 130;
const STEER_RATE = 2.55; // radians / s at full lock and speed
const DRIFT_STEER_BONUS = 1.45;
const GRIP_NORMAL = 7.5; // lateral velocity decay / s
const GRIP_DRIFTING = 1.6;
const DRIFT_CHARGE_TIME = 0.85; // seconds of drift per boost tier

export function createKartState(identity, gridSlot) {
  return {
    ...identity, // { id, name, color, accent, isPlayer, skill }
    x: 0, y: 0, heading: 0, vx: 0, vy: 0,
    steerVisual: 0,
    progressIndex: 0, // nearest centerline sample
    lateral: 0,
    totalProgress: 0, // unwrapped samples travelled; the ranking key
    lap: 1,
    lapStartTime: 0,
    lapTimes: [],
    bestLap: Infinity,
    finished: false,
    finishTime: 0,
    place: gridSlot + 1,
    surface: 'asphalt',
    drifting: false,
    driftDirection: 0,
    driftCharge: 0, // 0..2 tiers
    boostTime: 0,
    spinTime: 0,
    spinAngle: 0,
    shieldTime: 0,
    item: null, // held item id, see items-and-pickups.js
    itemRoulette: 0, // seconds left rolling for an item
    offTrackTime: 0,
    wrongWay: false,
    distanceTravelled: 0,
  };
}

export function speedOf(kart) {
  return Math.hypot(kart.vx, kart.vy);
}

export function forwardSpeedOf(kart) {
  return kart.vx * Math.cos(kart.heading) + kart.vy * Math.sin(kart.heading);
}

// One simulation step. `input` is { throttle, brake, steer, drift } with
// steer in [-1, 1]; player and AI both drive through this same door.
export function stepKart(kart, input, dt, raceTime) {
  const forwardX = Math.cos(kart.heading);
  const forwardY = Math.sin(kart.heading);
  const forwardSpeed = kart.vx * forwardX + kart.vy * forwardY;
  const lateralSpeed = -kart.vx * forwardY + kart.vy * forwardX;
  const speed = Math.abs(forwardSpeed);

  kart.steerVisual += ((input.steer || 0) - kart.steerVisual) * Math.min(1, dt * 10);

  if (kart.spinTime > 0) {
    // A hit spins the kart exactly once: one full turn, no steering,
    // strong drag, then control returns cleanly.
    kart.spinTime -= dt;
    kart.spinAngle += dt * (Math.PI * 2 / 1.05);
    kart.heading += dt * (Math.PI * 2 / 1.05);
    kart.vx *= Math.max(0, 1 - dt * 2.6);
    kart.vy *= Math.max(0, 1 - dt * 2.6);
    kart.drifting = false;
    kart.driftCharge = 0;
  } else {
    updateDrift(kart, input, forwardSpeed, dt);
    const steerAuthority = Math.min(1, speed / 150) * (forwardSpeed < -5 ? -1 : 1);
    const driftBonus = kart.drifting ? DRIFT_STEER_BONUS : 1;
    kart.heading += (input.steer || 0) * STEER_RATE * driftBonus * steerAuthority * dt;

    const topSpeed = topSpeedFor(kart);
    let accel = 0;
    if (input.throttle && forwardSpeed < topSpeed) accel = ENGINE_ACCEL;
    if (input.brake) accel = forwardSpeed > 30 ? -ENGINE_ACCEL * 1.5 : -ENGINE_ACCEL * 0.55;
    if (kart.boostTime > 0) {
      kart.boostTime -= dt;
      accel = Math.max(accel, ENGINE_ACCEL * 1.9);
    }
    kart.vx += forwardX * accel * dt;
    kart.vy += forwardY * accel * dt;

    // Grip: bleed lateral velocity so the kart mostly goes where it
    // points; drifting loosens the bleed and lets the tail step out.
    const grip = kart.drifting ? GRIP_DRIFTING : GRIP_NORMAL;
    const bleed = Math.min(1, grip * dt);
    kart.vx -= -forwardY * lateralSpeed * bleed;
    kart.vy -= forwardX * lateralSpeed * bleed;

    // Rolling drag, heavier off the asphalt.
    const drag = surfaceDrag(kart);
    kart.vx *= Math.max(0, 1 - drag * dt);
    kart.vy *= Math.max(0, 1 - drag * dt);
    if (forwardSpeed < -REVERSE_TOP_SPEED) {
      kart.vx -= forwardX * ENGINE_ACCEL * dt;
      kart.vy -= forwardY * ENGINE_ACCEL * dt;
    }
  }

  kart.x += kart.vx * dt;
  kart.y += kart.vy * dt;
  kart.distanceTravelled += speedOf(kart) * dt;
  if (kart.shieldTime > 0) kart.shieldTime -= dt;

  updateProgress(kart, raceTime);
}

function updateDrift(kart, input, forwardSpeed, dt) {
  const wantsDrift = input.drift && Math.abs(input.steer || 0) > 0.25 && forwardSpeed > 190;
  if (wantsDrift && !kart.drifting) {
    kart.drifting = true;
    kart.driftDirection = Math.sign(input.steer);
    kart.driftCharge = 0;
  } else if (kart.drifting && (!input.drift || forwardSpeed < 120)) {
    // Releasing the drift pays out the charged boost: tier 1 a nudge,
    // tier 2 (orange sparks) a proper shove down the next straight.
    if (kart.driftCharge >= 1) {
      kart.boostTime = Math.max(kart.boostTime, kart.driftCharge >= 2 ? 1.35 : 0.65);
    }
    kart.drifting = false;
    kart.driftCharge = 0;
  }
  if (kart.drifting) {
    kart.driftCharge = Math.min(2.4, kart.driftCharge + dt / DRIFT_CHARGE_TIME);
    kart.heading += kart.driftDirection * 0.55 * dt; // tail-out attitude
  }
}

export function topSpeedFor(kart) {
  if (kart.boostTime > 0) return BOOST_TOP_SPEED;
  switch (kart.surface) {
    case 'sand': return BASE_TOP_SPEED * 0.52;
    case 'water': return BASE_TOP_SPEED * 0.38;
    case 'sandbar': return BASE_TOP_SPEED * 0.58; // boost through it or crawl
    case 'kerb': return BASE_TOP_SPEED * 0.94;
    default: return BASE_TOP_SPEED * (kart.topSpeedFactor || 1);
  }
}

function surfaceDrag(kart) {
  switch (kart.surface) {
    case 'sand': return 1.15;
    case 'water': return 1.7;
    case 'sandbar': return kart.boostTime > 0 ? 0.25 : 0.95;
    case 'kerb': return 0.35;
    default: return 0.22;
  }
}

// Track where the kart is in the race: nearest sample, unwrapped total
// progress, lap timing, wrong-way and stranded-off-track detection.
function updateProgress(kart, raceTime) {
  const near = nearestProgress(kart.x, kart.y, kart.progressIndex);
  let delta = near.index - kart.progressIndex;
  if (delta > SAMPLE_COUNT / 2) delta -= SAMPLE_COUNT;
  if (delta < -SAMPLE_COUNT / 2) delta += SAMPLE_COUNT;
  // The sandbar cut legitimately jumps progress forward; a jump backward
  // that large means the window latched onto the wrong leg of the track.
  if (delta > -60) kart.totalProgress += delta;
  kart.progressIndex = near.index;
  kart.lateral = near.lateral;
  kart.surface = surfaceAt(kart.x, kart.y, near.distance);

  const headingError = angleDifference(kart.heading, trackAngleAt(near.index));
  kart.wrongWay = Math.abs(headingError) > 2.2 && speedOf(kart) > 90 && !kart.finished;
  kart.offTrackTime = near.distance > 430 ? kart.offTrackTime + 1 / 60 : 0;

  const lapNow = Math.floor(kart.totalProgress / SAMPLE_COUNT) + 1;
  if (lapNow > kart.lap && !kart.finished) {
    const lapTime = raceTime - kart.lapStartTime;
    if (kart.lap >= 1 && lapTime > 5) {
      kart.lapTimes.push(lapTime);
      kart.bestLap = Math.min(kart.bestLap, lapTime);
    }
    kart.lap = lapNow;
    kart.lapStartTime = raceTime;
  }
}

function trackAngleAt(index) {
  return CENTERLINE[wrapIndex(index)].angle;
}

export function angleDifference(a, b) {
  let diff = a - b;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

// Body contact: karts are soft circles that shove each other apart and
// trade a little momentum, so a crowded grid jostles instead of stacking.
export function resolveKartContact(karts) {
  for (let i = 0; i < karts.length; i++) {
    for (let j = i + 1; j < karts.length; j++) {
      const a = karts[i], b = karts[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = KART_RADIUS * 1.72;
      if (dist === 0 || dist >= minDist) continue;
      const push = (minDist - dist) / 2;
      const nx = dx / dist, ny = dy / dist;
      a.x -= nx * push; a.y -= ny * push;
      b.x += nx * push; b.y += ny * push;
      const relative = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (relative < 0) {
        const impulse = -relative * 0.42;
        a.vx -= nx * impulse; a.vy -= ny * impulse;
        b.vx += nx * impulse; b.vy += ny * impulse;
      }
    }
  }
}

// A hit lands: shield eats it, otherwise the kart spins exactly once.
export function applyHit(kart) {
  if (kart.shieldTime > 0) {
    kart.shieldTime = 0;
    return 'blocked';
  }
  if (kart.spinTime > 0) return 'already-spinning';
  kart.spinTime = 1.05;
  kart.spinAngle = 0;
  kart.boostTime = 0;
  return 'spun';
}
