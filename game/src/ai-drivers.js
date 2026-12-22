// ai-drivers.js — the seven rival drivers. Each has a personality (pace,
// aggression, drift appetite, preferred racing line), steers toward a
// lookahead point on the centerline, brakes for curvature, drifts the
// sharp corners, dodges kelp slicks, uses items with intent, and gets a
// gentle rubber-band so the pack stays a race instead of a parade.

import { pointAtProgress, curvatureAhead, TRACK_HALF_WIDTH } from './track-geometry.js';
import { angleDifference, speedOf } from './kart-physics.js';

// The starting grid: eight distinct karts, the player in sunset orange
// at the very back of the grid — the comeback is the game.
export const GRID_IDENTITIES = [
  { id: 'pip', name: 'PIP', color: '#37c8e8', accent: '#0b5f7a', skill: 0.985, aggression: 0.4, driftAppetite: 0.7 },
  { id: 'moss', name: 'MOSS', color: '#69d95f', accent: '#1e6b1a', skill: 0.975, aggression: 0.3, driftAppetite: 0.5 },
  { id: 'violet', name: 'VIOLET', color: '#b06ae8', accent: '#4c1d7a', skill: 0.99, aggression: 0.6, driftAppetite: 0.85 },
  { id: 'biscuit', name: 'BISCUIT', color: '#e8b04d', accent: '#7a4d0b', skill: 0.965, aggression: 0.25, driftAppetite: 0.4 },
  { id: 'coral', name: 'CORAL', color: '#ff6a7a', accent: '#8a1d2e', skill: 0.98, aggression: 0.55, driftAppetite: 0.75 },
  { id: 'indigo', name: 'INDIGO', color: '#4d6ae8', accent: '#1a2a7a', skill: 0.97, aggression: 0.45, driftAppetite: 0.6 },
  { id: 'pearl', name: 'PEARL', color: '#f2ead8', accent: '#8a7a4d', skill: 0.955, aggression: 0.2, driftAppetite: 0.35 },
  { id: 'you', name: 'YOU', color: '#ff7a29', accent: '#7a2e05', skill: 1, aggression: 0.5, driftAppetite: 0.8, isPlayer: true },
];

// Decide one AI kart's input for this step. `context` carries the race
// state the driver may react to: hazards to dodge, the player's progress
// for rubber-banding, and a seeded random source.
export function decideAiInput(kart, context, dt) {
  const speed = speedOf(kart);
  const bend = curvatureAhead(kart.progressIndex, 46);
  const sharpBend = curvatureAhead(kart.progressIndex, 26);

  // Racing line: hug the inside of the coming bend, with a personal
  // offset and a slow wander so no two karts trace the same ribbon.
  const insideLine = Math.max(-1, Math.min(1, -bend * 1.15)) * (TRACK_HALF_WIDTH - 34);
  const wander = Math.sin(context.raceTime * 0.35 + kart.id.length * 2.7) * 16;
  let targetLateral = insideLine * 0.72 + (kart.lineOffset || 0) + wander;
  targetLateral = Math.max(-TRACK_HALF_WIDTH + 26, Math.min(TRACK_HALF_WIDTH - 26, targetLateral));

  // Dodge kelp slicks sitting on the line ahead.
  for (const slick of context.hazards) {
    const dx = slick.x - kart.x, dy = slick.y - kart.y;
    const ahead = dx * Math.cos(kart.heading) + dy * Math.sin(kart.heading);
    const side = -dx * Math.sin(kart.heading) + dy * Math.cos(kart.heading);
    if (ahead > 30 && ahead < 190 && Math.abs(side) < 60) {
      targetLateral += side > 0 ? -85 : 85;
    }
  }

  const lookahead = 11 + speed * 0.042; // samples ahead (~290 units at full pace)
  const target = pointAtProgress(kart.totalProgress + lookahead, targetLateral);
  const wantedHeading = Math.atan2(target.y - kart.y, target.x - kart.x);
  const headingError = angleDifference(wantedHeading, kart.heading);
  const steer = Math.max(-1, Math.min(1, headingError * 2.1));

  // Pace: skill sets the ceiling, curvature sets the braking, and the
  // rubber band keeps rivals within sight of the player either way.
  const gapToPlayer = kart.totalProgress - context.playerProgress;
  const rubberBand = Math.max(-0.07, Math.min(0.09, -gapToPlayer * 0.00035));
  kart.topSpeedFactor = kart.skill + rubberBand;
  const cornerSpeed = 405 * (1 - Math.min(0.52, Math.abs(bend) * 0.34));
  const braking = speed > cornerSpeed + 26 && Math.abs(bend) > 0.55;

  // Drift the genuinely sharp corners when the personality allows it;
  // the charged boost is how AI karts fire out of the hairpin.
  const wantsDrift =
    Math.abs(sharpBend) > 0.62 &&
    speed > 250 &&
    kart.driftAppetite > 0.45 &&
    Math.sign(sharpBend) === Math.sign(steer || sharpBend);

  // Item intent: boosts on straights, seekers when someone is in range,
  // shields when a spark is coming, slicks when chased closely.
  kart.itemThinkTime = (kart.itemThinkTime || 0) - dt;
  let useItemNow = false;
  if (kart.item && kart.itemThinkTime <= 0) {
    kart.itemThinkTime = 0.4;
    if (kart.item === 'boost') useItemNow = Math.abs(bend) < 0.65 && speed > 170;
    if (kart.item === 'seeker') useItemNow = kart.place > 1;
    if (kart.item === 'shield') useItemNow = context.incomingSparkFor === kart.id || kart.place <= 4;
    if (kart.item === 'slick') useItemNow = kart.place <= 5;
    if (useItemNow && context.rand() < 0.45 + kart.aggression * 0.55) {
      context.requestItemUse(kart);
    }
  }

  // Recovery: if spun or facing the wrong way, point back at the road.
  if (kart.spinTime > 0) return { throttle: false, brake: false, steer: 0, drift: false };
  const recovering = Math.abs(headingError) > 2.4 && speed < 60;
  return {
    throttle: !braking,
    brake: braking || recovering,
    steer: recovering ? -steer : steer,
    drift: wantsDrift,
  };
}

// Autopilot for the player's kart, used by the title-screen attract mode
// and the photo scenes: same brain as the rivals, top-skill settings.
export function decideAutopilotInput(kart, context, dt) {
  const ghost = { ...kart, skill: 1.13, aggression: 0.9, driftAppetite: 0.95, lineOffset: 0 };
  const ghostContext = { ...context, requestItemUse: () => context.requestItemUse(kart) };
  const input = decideAiInput(ghost, ghostContext, dt);
  kart.topSpeedFactor = ghost.topSpeedFactor;
  kart.itemThinkTime = ghost.itemThinkTime;
  return input;
}
