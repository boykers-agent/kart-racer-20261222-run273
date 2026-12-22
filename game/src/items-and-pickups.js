// items-and-pickups.js — the comeback economy: glowing item boxes across
// the track, a position-weighted roulette (trailing karts draw stronger
// items), and the four original items themselves — Ember Boost, Bubble
// Shield, Seeker Spark and Kelp Slick — plus boost pads and their
// projectiles/hazards in flight.

import {
  ITEM_ROW_FRACTIONS, BOOST_PAD_FRACTIONS, SAMPLE_COUNT, pointAtProgress,
} from './track-geometry.js';
import { applyHit, speedOf } from './kart-physics.js';

export const ITEMS = {
  boost: { id: 'boost', label: 'EMBER BOOST', icon: 'flame', color: '#ff8a3d' },
  shield: { id: 'shield', label: 'BUBBLE SHIELD', icon: 'bubble', color: '#4dd8ff' },
  seeker: { id: 'seeker', label: 'SEEKER SPARK', icon: 'spark', color: '#ffe14d' },
  slick: { id: 'slick', label: 'KELP SLICK', icon: 'kelp', color: '#7ee06a' },
};

// Weighted by race place: the leader mostly draws defence, last place
// mostly draws the tools to claw back. This is the comeback engine.
const ROULETTE_BY_PLACE = [
  ['slick', 'slick', 'shield', 'boost'],
  ['slick', 'shield', 'boost', 'seeker'],
  ['shield', 'boost', 'seeker', 'slick'],
  ['boost', 'seeker', 'shield', 'boost'],
  ['boost', 'seeker', 'boost', 'shield'],
  ['seeker', 'boost', 'boost', 'seeker'],
  ['boost', 'boost', 'seeker', 'seeker'],
  ['boost', 'seeker', 'boost', 'boost'],
];

export function rollItemForPlace(place, rand) {
  const table = ROULETTE_BY_PLACE[Math.min(place - 1, ROULETTE_BY_PLACE.length - 1)];
  return table[Math.floor(rand() * table.length)];
}

// Five boxes fanned across each row so the whole pack can grab one.
export function buildItemBoxes() {
  const boxes = [];
  for (const fraction of ITEM_ROW_FRACTIONS) {
    for (const lateral of [-72, -36, 0, 36, 72]) {
      const p = pointAtProgress(fraction * SAMPLE_COUNT, lateral);
      boxes.push({
        x: p.x, y: p.y, lateral,
        progress: fraction * SAMPLE_COUNT,
        active: true, respawnTime: 0, bobPhase: Math.random() * Math.PI * 2,
      });
    }
  }
  return boxes;
}

export function buildBoostPads() {
  return BOOST_PAD_FRACTIONS.map((fraction) => {
    const p = pointAtProgress(fraction * SAMPLE_COUNT, 0);
    return { x: p.x, y: p.y, angle: p.angle, progress: fraction * SAMPLE_COUNT };
  });
}

// Per-frame pickup logic: boxes spin, get collected, and respawn after a
// few seconds so every lap's rows are live for the whole field.
export function updateItemBoxes(boxes, karts, dt, events) {
  for (const box of boxes) {
    if (!box.active) {
      box.respawnTime -= dt;
      if (box.respawnTime <= 0) box.active = true;
      continue;
    }
    for (const kart of karts) {
      if (kart.item || kart.itemRoulette > 0 || kart.finished) continue;
      if (Math.hypot(kart.x - box.x, kart.y - box.y) < 54) {
        box.active = false;
        box.respawnTime = 4.5;
        kart.itemRoulette = 0.85; // the slot-machine moment
        events.push({ type: 'pickup', kart });
        break;
      }
    }
  }
}

export function updateRoulettes(karts, dt, rand, events) {
  for (const kart of karts) {
    if (kart.itemRoulette <= 0) continue;
    kart.itemRoulette -= dt;
    if (kart.itemRoulette <= 0) {
      kart.item = rollItemForPlace(kart.place, rand);
      events.push({ type: 'item-ready', kart, item: kart.item });
    }
  }
}

// Boost pads: drive over the chevrons, get shoved. A short cooldown per
// kart stops a pad from retriggering while you sit on it.
export function updateBoostPads(pads, karts, dt, events) {
  for (const kart of karts) {
    kart.padCooldown = Math.max(0, (kart.padCooldown || 0) - dt);
    if (kart.padCooldown > 0 || kart.spinTime > 0) continue;
    for (const pad of pads) {
      if (Math.hypot(kart.x - pad.x, kart.y - pad.y) < 58) {
        kart.boostTime = Math.max(kart.boostTime, 1.15);
        kart.padCooldown = 1.6;
        events.push({ type: 'boost-pad', kart });
        break;
      }
    }
  }
}

// Fire the held item. Returns the event the director should announce.
export function useItem(kart, karts, hazards, projectiles) {
  const item = kart.item;
  if (!item || kart.spinTime > 0) return null;
  kart.item = null;
  if (item === 'boost') {
    kart.boostTime = Math.max(kart.boostTime, 1.7);
    return { type: 'item-boost', kart };
  }
  if (item === 'shield') {
    kart.shieldTime = 7;
    return { type: 'item-shield', kart };
  }
  if (item === 'slick') {
    const behindX = kart.x - Math.cos(kart.heading) * 52;
    const behindY = kart.y - Math.sin(kart.heading) * 52;
    hazards.push({ x: behindX, y: behindY, owner: kart.id, age: 0, life: 26 });
    return { type: 'item-slick', kart };
  }
  if (item === 'seeker') {
    // The spark hunts the kart directly ahead in the standings — a
    // comeback tool that reads clearly before it ever lands.
    const ahead = karts
      .filter((other) => other !== kart && !other.finished && other.totalProgress > kart.totalProgress)
      .sort((a, b) => a.totalProgress - b.totalProgress)[0];
    projectiles.push({
      x: kart.x + Math.cos(kart.heading) * 40,
      y: kart.y + Math.sin(kart.heading) * 40,
      heading: kart.heading,
      speed: Math.max(speedOf(kart), 300) + 260,
      owner: kart.id,
      target: ahead || null,
      age: 0, life: 6,
    });
    return { type: 'item-seeker', kart, target: ahead || null };
  }
  return null;
}

export function updateProjectiles(projectiles, karts, dt, events) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const spark = projectiles[i];
    spark.age += dt;
    if (spark.target && !spark.target.finished) {
      const wanted = Math.atan2(spark.target.y - spark.y, spark.target.x - spark.x);
      let diff = wanted - spark.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      spark.heading += Math.max(-2.9 * dt, Math.min(2.9 * dt, diff));
    }
    spark.x += Math.cos(spark.heading) * spark.speed * dt;
    spark.y += Math.sin(spark.heading) * spark.speed * dt;
    let dead = spark.age > spark.life;
    for (const kart of karts) {
      if (kart.id === spark.owner && spark.age < 0.6) continue;
      if (Math.hypot(kart.x - spark.x, kart.y - spark.y) < 40) {
        const result = applyHit(kart);
        events.push({ type: 'spark-hit', kart, result });
        dead = true;
        break;
      }
    }
    if (dead) projectiles.splice(i, 1);
  }
}

export function updateHazards(hazards, karts, dt, events) {
  for (let i = hazards.length - 1; i >= 0; i--) {
    const slick = hazards[i];
    slick.age += dt;
    if (slick.age > slick.life) { hazards.splice(i, 1); continue; }
    for (const kart of karts) {
      if (kart.id === slick.owner && slick.age < 1.2) continue;
      if (kart.spinTime > 0) continue;
      if (Math.hypot(kart.x - slick.x, kart.y - slick.y) < 36) {
        const result = applyHit(kart);
        events.push({ type: 'slick-hit', kart, result });
        hazards.splice(i, 1);
        break;
      }
    }
  }
}
