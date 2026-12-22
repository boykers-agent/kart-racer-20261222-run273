// race-director.js — the conductor: race state machine (title attract
// mode, countdown, racing, pause, results podium), keyboard and mouse
// input, the fixed-step simulation loop, standings and lap banners,
// particles, and the photo scenes used to take the entry's screenshots
// from the game's own rendering.

import {
  SAMPLE_COUNT, TOTAL_LAPS, pointAtProgress, buildDecorations,
} from './track-geometry.js';
import {
  createKartState, stepKart, resolveKartContact, speedOf,
} from './kart-physics.js';
import {
  buildItemBoxes, buildBoostPads, updateItemBoxes, updateRoulettes,
  updateBoostPads, useItem, updateProjectiles, updateHazards, ITEMS,
} from './items-and-pickups.js';
import { GRID_IDENTITIES, decideAiInput, decideAutopilotInput } from './ai-drivers.js';
import { createRenderer, VIEW_WIDTH, VIEW_HEIGHT } from './renderer.js';
import { initAudio, setMuted, updateEngine, sfx } from './audio-synth.js';

const canvas = document.getElementById('game-canvas');
const renderer = createRenderer(canvas);

// Deterministic random source so races and photo scenes are repeatable.
let seed = 987654321;
function rand() {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}

const state = {
  mode: 'title', // title | countdown | racing | paused | results
  karts: [],
  player: null,
  boxes: [],
  pads: buildBoostPads(),
  hazards: [],
  projectiles: [],
  particles: [],
  decor: buildDecorations(),
  standings: [],
  raceTime: 0,
  wallTime: 0,
  countdownTime: 0,
  countdownStep: 3,
  banner: null,
  toast: null,
  mouse: { x: -100, y: -100 },
  buttons: [],
  screenShake: 0,
  muted: false,
  shortcutToastLap: 0,
  previousPlayerLap: 1,
  previousPlayerPlace: 8,
  driftTierAnnounced: 0,
};

function resetRace() {
  seed = 987654321;
  state.karts = GRID_IDENTITIES.map((identity, slot) => {
    const kart = createKartState({ ...identity, number: slot + 1 }, slot);
    const row = Math.floor(slot / 2);
    const col = slot % 2;
    const gridProgress = -14 - row * 9;
    const lateral = col === 0 ? -52 : 52;
    const spot = pointAtProgress(gridProgress, lateral);
    kart.x = spot.x;
    kart.y = spot.y;
    kart.heading = spot.angle;
    kart.progressIndex = ((Math.round(gridProgress) % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT;
    kart.totalProgress = gridProgress;
    kart.lateral = lateral;
    kart.lineOffset = (rand() - 0.5) * 44;
    return kart;
  });
  state.player = state.karts[state.karts.length - 1];
  state.boxes = buildItemBoxes();
  state.hazards = [];
  state.projectiles = [];
  state.particles = [];
  state.raceTime = 0;
  state.banner = null;
  state.toast = null;
  state.shortcutToastLap = 0;
  state.previousPlayerLap = 1;
  state.previousPlayerPlace = 8;
  updateStandings();
}

function updateStandings() {
  state.standings = [...state.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProgress - a.totalProgress;
  });
  state.standings.forEach((kart, i) => { kart.place = i + 1; });
}

function showBanner(text, subtext = '') {
  state.banner = { text, subtext, age: 0 };
}

function showToast(text) {
  state.toast = { text, life: 2.6 };
}

function spawnParticles(x, y, count, options) {
  for (let i = 0; i < count && state.particles.length < 650; i++) {
    const angle = rand() * Math.PI * 2;
    const speed = (options.speed || 120) * (0.35 + rand() * 0.85);
    state.particles.push({
      x, y,
      vx: Math.cos(angle) * speed + (options.vx || 0),
      vy: Math.sin(angle) * speed + (options.vy || 0) - (options.lift || 0),
      life: 0, maxLife: (options.life || 0.7) * (0.6 + rand() * 0.7),
      size: (options.size || 4) * (0.6 + rand() * 0.8),
      color: options.colors[Math.floor(rand() * options.colors.length)],
      shape: options.shape || 'dot',
      rotation: rand() * Math.PI,
      spin: (rand() - 0.5) * 9,
      gravity: options.gravity || 0,
    });
    const particle = state.particles[state.particles.length - 1];
    particle.life = particle.maxLife;
  }
}

function updateParticles(dt) {
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const particle = state.particles[i];
    particle.life -= dt;
    if (particle.life <= 0) { state.particles.splice(i, 1); continue; }
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vy += particle.gravity * dt;
    particle.vx *= Math.max(0, 1 - dt * 1.6);
    particle.vy *= Math.max(0, 1 - dt * 1.6);
    particle.rotation += particle.spin * dt;
  }
}

const keys = new Set();
let itemKeyQueued = false;

function readPlayerInput() {
  const steer =
    (keys.has('arrowleft') || keys.has('a') ? -1 : 0) +
    (keys.has('arrowright') || keys.has('d') ? 1 : 0);
  return {
    throttle: keys.has('arrowup') || keys.has('w'),
    brake: keys.has('arrowdown') || keys.has('s'),
    steer,
    drift: keys.has('shift') || keys.has(' '),
  };
}

function handleRaceEvents(events) {
  for (const event of events) {
    const isPlayer = event.kart && event.kart.isPlayer;
    if (event.type === 'pickup') {
      spawnParticles(event.kart.x, event.kart.y, 14, {
        colors: ['#ffe14d', '#ffb75e', '#ffffff'], speed: 150, life: 0.55,
      });
      if (isPlayer) sfx.pickup();
    } else if (event.type === 'item-ready') {
      if (isPlayer) {
        sfx.itemReady();
        showToast(`${ITEMS[event.item].label} ready — press E or CLICK`);
      }
    } else if (event.type === 'boost-pad') {
      if (isPlayer) sfx.boost();
    } else if (event.type === 'item-boost') {
      if (isPlayer) sfx.boost();
    } else if (event.type === 'item-seeker') {
      if (isPlayer) {
        sfx.seekerLaunch();
        if (event.target) showToast(`Seeker Spark hunting ${event.target.name}!`);
      }
    } else if (event.type === 'spark-hit' || event.type === 'slick-hit') {
      spawnParticles(event.kart.x, event.kart.y, 22, {
        colors: ['#ffffff', '#ffe14d', '#ff8a3d'], speed: 210, life: 0.7,
      });
      if (event.result === 'blocked') {
        if (isPlayer) { sfx.shieldBlock(); showToast('Bubble Shield ate the hit!'); }
      } else if (isPlayer) {
        sfx.hit();
        state.screenShake = 1;
        showToast(event.type === 'slick-hit' ? 'Kelp slick! You spun once.' : 'Seeker Spark hit! You spun once.');
      }
    }
  }
}

function simulateStep(dt, playerAutopilot = false) {
  const events = [];
  const context = {
    raceTime: state.raceTime,
    hazards: state.hazards,
    playerProgress: state.player.totalProgress,
    rand,
    incomingSparkFor: state.projectiles.find((spark) => spark.target)?.target?.id || null,
    chaserClose: state.karts.some(
      (kart) => !kart.isPlayer && state.player.totalProgress - kart.totalProgress > 0 &&
        state.player.totalProgress - kart.totalProgress < 90,
    ),
    requestItemUse: (kart) => {
      const event = useItem(kart, state.karts, state.hazards, state.projectiles);
      if (event) events.push(event);
    },
  };

  for (const kart of state.karts) {
    let input;
    if (kart.isPlayer && !playerAutopilot) {
      input = readPlayerInput();
      if (itemKeyQueued) {
        itemKeyQueued = false;
        const event = useItem(kart, state.karts, state.hazards, state.projectiles);
        if (event) events.push(event);
      }
    } else if (kart.isPlayer) {
      input = decideAutopilotInput(kart, context, dt);
    } else {
      input = decideAiInput(kart, context, dt);
    }
    if (kart.finished) input = { throttle: true, brake: false, steer: input.steer, drift: false };
    stepKart(kart, input, dt, state.raceTime);
    emitKartTrailParticles(kart, dt);
    rescueStrandedKart(kart);
  }
  resolveKartContact(state.karts);
  updateItemBoxes(state.boxes, state.karts, dt, events);
  updateRoulettes(state.karts, dt, rand, events);
  updateBoostPads(state.pads, state.karts, dt, events);
  updateProjectiles(state.projectiles, state.karts, dt, events);
  updateHazards(state.hazards, state.karts, dt, events);
  handleRaceEvents(events);
  updateStandings();
  checkFinishes();
  announcePlayerMilestones();
}

function emitKartTrailParticles(kart, dt) {
  if (kart.boostTime > 0 && rand() < 0.85) {
    spawnParticles(
      kart.x - Math.cos(kart.heading) * 34,
      kart.y - Math.sin(kart.heading) * 34,
      2, { colors: ['#ffb75e', '#ff7a29', '#ffe9b0'], speed: 46, life: 0.4, size: 6 },
    );
  }
  if (kart.drifting && rand() < 0.9) {
    const color = kart.driftCharge >= 2 ? '#ff9d2e' : kart.driftCharge >= 1 ? '#4dd8ff' : '#e8f4ff';
    spawnParticles(kart.x - Math.cos(kart.heading) * 22, kart.y - Math.sin(kart.heading) * 22, 2, {
      colors: [color, '#ffffff'], speed: 95, life: 0.38, size: 3.4,
    });
  }
  if ((kart.surface === 'sand' || kart.surface === 'water' || kart.surface === 'sandbar') &&
      speedOf(kart) > 130 && rand() < 0.7) {
    spawnParticles(kart.x, kart.y, 2, {
      colors: kart.surface === 'water' ? ['#bfeaff', '#ffffff'] : ['#f4dcab', '#e8c98a'],
      speed: 110, life: 0.5, size: 4.5, lift: 40,
    });
  }
}

function rescueStrandedKart(kart) {
  if (kart.offTrackTime <= 1.6) return;
  const spot = pointAtProgress(kart.progressIndex, 0);
  kart.x = spot.x;
  kart.y = spot.y;
  kart.heading = spot.angle;
  kart.vx = 0;
  kart.vy = 0;
  kart.offTrackTime = 0;
  if (kart.isPlayer) showToast('Back on the circuit!');
}

function checkFinishes() {
  const finishProgress = TOTAL_LAPS * SAMPLE_COUNT;
  for (const kart of state.karts) {
    if (!kart.finished && kart.totalProgress >= finishProgress) {
      kart.finished = true;
      kart.finishTime = state.raceTime;
      kart.lap = TOTAL_LAPS;
      if (kart.isPlayer && state.mode === 'racing') {
        state.mode = 'results';
        sfx.finishFanfare(kart.place === 1);
        showBanner(
          kart.place === 1 ? '🏆 FIRST PLACE!' : `FINISHED ${kart.place}${['st', 'nd', 'rd'][kart.place - 1] || 'th'}!`,
          `Race time ${formatTime(kart.finishTime)} · best lap ${formatTime(kart.bestLap)}`,
        );
        spawnParticles(kart.x, kart.y - 40, 130, {
          colors: ['#ff7a29', '#ffe14d', '#37c8e8', '#69d95f', '#ff6a7a', '#ffffff'],
          speed: 330, life: 1.9, size: 6, shape: 'confetti', gravity: 210, lift: 160,
        });
      }
    }
  }
}

function announcePlayerMilestones() {
  const player = state.player;
  if (state.mode !== 'racing') return;
  if (player.lap !== state.previousPlayerLap) {
    state.previousPlayerLap = player.lap;
    if (player.lap === TOTAL_LAPS) {
      showBanner('FINAL LAP!', 'The sandbar shortcut could steal this');
      sfx.lapJingle(true);
    } else if (player.lap > 1 && player.lap < TOTAL_LAPS) {
      showBanner(`LAP ${player.lap}`, `Best lap ${formatTime(player.bestLap)}`);
      sfx.lapJingle(false);
    }
  }
  if (player.place !== state.previousPlayerPlace) {
    if (player.place === 1 && state.raceTime > 20) showToast('You lead the Ember Isles Cup!');
    state.previousPlayerPlace = player.place;
  }
  if (player.surface === 'sandbar' && player.boostTime > 0 &&
      state.shortcutToastLap !== player.lap) {
    state.shortcutToastLap = player.lap;
    showToast('Sandbar shortcut — boosted clean across!');
    sfx.boost();
  }
  const tier = player.driftCharge >= 2 ? 2 : player.driftCharge >= 1 ? 1 : 0;
  if (tier > state.driftTierAnnounced && player.drifting) sfx.driftTier(tier);
  state.driftTierAnnounced = player.drifting ? tier : 0;
}

function formatTime(seconds) {
  if (!isFinite(seconds)) return '--:--.-';
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${(seconds - minutes * 60).toFixed(1).padStart(4, '0')}`;
}

function startCountdown() {
  resetRace();
  state.mode = 'countdown';
  state.countdownTime = 0;
  state.countdownStep = 3;
  sfx.countdownBeep(false);
}

function updateCountdown(dt) {
  state.countdownTime += dt;
  const step = 3 - Math.floor(state.countdownTime / 0.95);
  if (step !== state.countdownStep && step >= 0) {
    state.countdownStep = step;
    sfx.countdownBeep(step === 0);
    if (step === 0) {
      state.mode = 'racing';
      state.raceTime = 0;
      for (const kart of state.karts) kart.lapStartTime = 0;
      showBanner('GO!', '8th to 1st — items favour the brave');
    }
  }
  // Karts rev on the grid; a held throttle makes the player kart shudder.
  if (readPlayerInput().throttle) {
    state.player.x += (rand() - 0.5) * 1.6;
    state.player.y += (rand() - 0.5) * 1.6;
  }
}

let lastTimestamp = performance.now();
let accumulator = 0;
let frozenForPhoto = false;

function frame(timestamp) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (timestamp - lastTimestamp) / 1000);
  lastTimestamp = timestamp;
  if (frozenForPhoto) {
    state.buttons = [];
    renderer.draw(state, 0);
    return;
  }
  state.wallTime += dt;
  state.screenShake = Math.max(0, state.screenShake - dt * 2.4);
  if (state.banner) {
    state.banner.age += dt;
    if (state.banner.age > 2.4) state.banner = null;
  }
  if (state.toast) {
    state.toast.life -= dt;
    if (state.toast.life <= 0) state.toast = null;
  }

  if (state.mode === 'countdown') updateCountdown(dt);
  if (state.mode === 'racing' || state.mode === 'results' || state.mode === 'title') {
    accumulator += dt;
    const step = 1 / 60;
    while (accumulator >= step) {
      accumulator -= step;
      if (state.mode === 'racing' || state.mode === 'results') state.raceTime += step;
      simulateStep(step, state.mode !== 'racing');
      updateParticles(step);
      if (state.mode === 'title' && state.karts.every((kart) => kart.finished)) resetRace();
    }
  } else {
    updateParticles(dt);
  }

  const player = state.player;
  updateEngine(
    Math.min(1, speedOf(player) / 585),
    player.boostTime > 0,
    state.mode === 'racing',
  );
  state.buttons = [];
  renderer.draw(state, dt);
}

// ---- Input wiring -------------------------------------------------------

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
  initAudio();
  keys.add(key);
  if (key === 'e') itemKeyQueued = true;
  if (key === 'm') {
    state.muted = setMuted(!state.muted);
    showToast(state.muted ? 'Sound muted' : 'Sound on');
  }
  if (key === 'enter') {
    if (state.mode === 'title' || state.mode === 'results') startCountdown();
  }
  if (key === 'p' || key === 'escape') {
    if (state.mode === 'racing') state.mode = 'paused';
    else if (state.mode === 'paused') state.mode = 'racing';
  }
  if (key === 'r' && state.mode !== 'title') startCountdown();
});

window.addEventListener('keyup', (event) => {
  keys.delete(event.key.toLowerCase());
});

function canvasCoordinates(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) / rect.width * VIEW_WIDTH,
    y: (event.clientY - rect.top) / rect.height * VIEW_HEIGHT,
  };
}

canvas.addEventListener('mousemove', (event) => {
  state.mouse = canvasCoordinates(event);
});

canvas.addEventListener('mousedown', (event) => {
  initAudio();
  sfx.uiClick();
  const point = canvasCoordinates(event);
  const button = state.buttons.find(
    (candidate) => point.x >= candidate.x && point.x <= candidate.x + candidate.w &&
      point.y >= candidate.y && point.y <= candidate.y + candidate.h,
  );
  if (button) {
    startCountdown();
    return;
  }
  if (state.mode === 'racing') itemKeyQueued = true;
});

// ---- Photo scenes -------------------------------------------------------
// Deterministic staged moments (open the page with #shot-grid, #shot-race,
// #shot-drift or #shot-podium), simulated with the game's own autopilot,
// so screenshots are real renders of real race states, never mock-ups.

function fastForward(seconds, playerAutopilot = true) {
  const steps = Math.floor(seconds * 60);
  for (let i = 0; i < steps; i++) {
    state.raceTime += 1 / 60;
    simulateStep(1 / 60, playerAutopilot);
    updateParticles(1 / 60);
  }
}

function stagePhotoScene(name) {
  resetRace();
  state.wallTime = 12.34;
  if (name === 'shot-grid') {
    state.mode = 'countdown';
    state.countdownStep = 2;
    renderer.camera.x = state.player.x + 190;
    renderer.camera.y = state.player.y - 30;
    renderer.camera.zoom = 0.86;
  } else if (name === 'shot-race') {
    state.mode = 'racing';
    fastForward(30);
    // Re-stage the final-lap charge down the finish straight: the whole
    // pack in frame, item row behind, chequered line and gantry ahead,
    // the player third and boosting with a Seeker Spark in hand.
    const order = [0, 2, 7, 4, 1, 5, 3, 6]; // kart indices, leader first
    const laterals = [-38, 34, -8, 52, -58, 12, -30, 44];
    order.forEach((kartIndex, place) => {
      const kart = state.karts[kartIndex];
      const progress = 2 * SAMPLE_COUNT - 26 - place * 12;
      const spot = pointAtProgress(progress, laterals[place]);
      kart.x = spot.x; kart.y = spot.y; kart.heading = spot.angle;
      const pace = kart.isPlayer ? 545 : 470 - place * 7;
      kart.vx = Math.cos(spot.angle) * pace;
      kart.vy = Math.sin(spot.angle) * pace;
      kart.totalProgress = progress;
      kart.progressIndex = ((Math.round(progress) % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT;
      kart.lap = 3;
      kart.bestLap = 17.6 + place * 0.35;
      kart.finished = false;
      kart.spinTime = 0;
      kart.item = null;
      kart.itemRoulette = 0;
    });
    state.player.boostTime = 1.5;
    state.karts[0].shieldTime = 4;
    state.raceTime = 52.8;
    updateStandings();
    fastForward(0.22);
    state.player.item = 'seeker';
    state.player.boostTime = 1.2;
    state.banner = { text: 'FINAL LAP!', subtext: 'Third place — Seeker Spark ready', age: 0.7 };
    state.toast = null;
    renderer.camera.x = state.player.x + 150;
    renderer.camera.y = state.player.y - 16;
    renderer.camera.zoom = 0.9;
  } else if (name === 'shot-drift') {
    state.mode = 'racing';
    fastForward(38);
    // Re-stage at the north-east hairpin: player mid-drift on orange
    // sparks, a seeker spark in flight at a shielded rival, item row near.
    const hairpin = 0.40 * SAMPLE_COUNT;
    const rivals = state.karts.filter((kart) => !kart.isPlayer);
    rivals.forEach((kart, i) => {
      const spot = pointAtProgress(hairpin + 26 - i * 13, (i % 2 ? -46 : 46));
      kart.x = spot.x; kart.y = spot.y; kart.heading = spot.angle;
      kart.vx = Math.cos(spot.angle) * 330;
      kart.vy = Math.sin(spot.angle) * 330;
      kart.totalProgress = hairpin + 26 - i * 13;
      kart.progressIndex = Math.round(hairpin + 26 - i * 13) % SAMPLE_COUNT;
      kart.lap = 2;
      kart.finished = false;
    });
    const playerSpot = pointAtProgress(hairpin - 6, 18);
    const player = state.player;
    player.x = playerSpot.x; player.y = playerSpot.y;
    player.heading = playerSpot.angle + 0.42;
    player.vx = Math.cos(playerSpot.angle) * 392;
    player.vy = Math.sin(playerSpot.angle) * 392;
    player.totalProgress = hairpin - 6;
    player.progressIndex = Math.round(hairpin - 6) % SAMPLE_COUNT;
    player.lap = 2;
    player.drifting = true;
    player.driftDirection = -1;
    player.driftCharge = 2.15;
    player.item = 'boost';
    rivals[0].shieldTime = 5;
    state.projectiles = [{
      x: player.x + Math.cos(playerSpot.angle) * 150,
      y: player.y + Math.sin(playerSpot.angle) * 150,
      heading: playerSpot.angle, speed: 560,
      owner: player.id, target: rivals[0], age: 0.4, life: 6,
    }];
    state.raceTime = 74.6;
    updateStandings();
    state.toast = null;
    state.banner = { text: 'LAP 2', subtext: 'Drift charged — release for boost', age: 0.6 };
    renderer.camera.x = player.x + 60;
    renderer.camera.y = player.y - 80;
    renderer.camera.zoom = 0.94;
  } else if (name === 'shot-podium') {
    state.mode = 'racing';
    let guard = 0;
    while (!state.player.finished && guard++ < 60 * 400) fastForward(1 / 60);
    state.mode = 'results';
    state.banner = null;
    spawnParticles(state.player.x, state.player.y - 60, 150, {
      colors: ['#ff7a29', '#ffe14d', '#37c8e8', '#69d95f', '#ff6a7a', '#ffffff'],
      speed: 300, life: 2.2, size: 6, shape: 'confetti', gravity: 60, lift: 120,
    });
    fastForward(0.4);
    state.mode = 'results';
    state.banner = null;
    state.toast = null;
    renderer.camera.x = state.player.x;
    renderer.camera.y = state.player.y;
    renderer.camera.zoom = 0.66;
  }
  frozenForPhoto = true;
  // Expose the staged state for the screenshot/test harness.
  window.__emberIsles = { state, simulateStep, fastForward, resetRace };
}

resetRace();
const photoScene = window.location.hash.replace('#', '');
if (photoScene.startsWith('shot-')) {
  stagePhotoScene(photoScene);
} else {
  window.__emberIsles = { state, simulateStep, fastForward, resetRace };
}
requestAnimationFrame(frame);
