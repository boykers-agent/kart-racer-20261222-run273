// renderer.js — everything the player sees, drawn on one canvas: the
// lagoon and island, the circuit with its kerbs and chequered finish,
// karts distinct by colour, item boxes that read before they hit, drift
// sparks and boost flames, and a HUD where lap and position are readable
// at a glance. Also the title screen, countdown lights and podium.

import {
  CENTERLINE, SAMPLE_COUNT, TRACK_HALF_WIDTH, SANDBAR, WORLD, pointAtProgress,
} from './track-geometry.js';
import { ITEMS } from './items-and-pickups.js';
import { speedOf } from './kart-physics.js';

export const VIEW_WIDTH = 1280;
export const VIEW_HEIGHT = 720;

const FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const camera = { x: 1300, y: 900, zoom: 0.55 };

  function draw(state, dt) {
    updateCamera(state, dt);
    ctx.save();
    ctx.clearRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
    applyCameraTransform(state);
    drawLagoonAndIsland(state);
    drawSandbarShortcut(state);
    drawCircuitAsphaltAndKerbs(state);
    drawBoostPads(state);
    drawStartFinishLineAndGrid(state);
    drawIslandDecorations(state);
    drawKelpSlicks(state);
    drawItemBoxes(state);
    drawSeekerSparks(state);
    drawAllKarts(state);
    drawFinishGantryOverhead(state);
    drawParticles(state);
    ctx.restore();
    drawScreenVignette();
    if (state.mode === 'title') drawTitleScreen(state);
    else {
      drawRaceHud(state);
      drawMinimap(state);
      if (state.mode === 'countdown') drawCountdownLights(state);
      if (state.mode === 'paused') drawPausedOverlay(state);
      if (state.mode === 'results') drawResultsPodium(state);
    }
    if (state.banner) drawCenterBanner(state);
    if (state.toast) drawToast(state);
  }

  function updateCamera(state, dt) {
    if (state.mode === 'title') {
      const t = state.wallTime * 0.045;
      camera.x += ((1250 + Math.cos(t) * 520) - camera.x) * Math.min(1, dt * 1.4);
      camera.y += ((880 + Math.sin(t * 1.3) * 330) - camera.y) * Math.min(1, dt * 1.4);
      camera.zoom += (0.52 - camera.zoom) * Math.min(1, dt * 1.4);
      return;
    }
    const player = state.player;
    const lookX = player.x + Math.cos(player.heading) * 120 + player.vx * 0.22;
    const lookY = player.y + Math.sin(player.heading) * 90 + player.vy * 0.22;
    const speedRatio = Math.min(1, speedOf(player) / 585);
    const targetZoom = state.mode === 'results' ? 0.62 : 0.98 - speedRatio * 0.16;
    const ease = Math.min(1, dt * 4.2);
    camera.x += (lookX - camera.x) * ease;
    camera.y += (lookY - camera.y) * ease;
    camera.zoom += (targetZoom - camera.zoom) * Math.min(1, dt * 2.2);
  }

  function applyCameraTransform(state) {
    const shake = state.screenShake || 0;
    const shakeX = shake ? (Math.random() - 0.5) * shake * 22 : 0;
    const shakeY = shake ? (Math.random() - 0.5) * shake * 22 : 0;
    ctx.translate(VIEW_WIDTH / 2 + shakeX, VIEW_HEIGHT / 2 + shakeY);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);
  }

  function traceCenterlinePath() {
    ctx.beginPath();
    ctx.moveTo(CENTERLINE[0].x, CENTERLINE[0].y);
    for (let i = 1; i < SAMPLE_COUNT; i++) ctx.lineTo(CENTERLINE[i].x, CENTERLINE[i].y);
    ctx.closePath();
  }

  function strokeCenterline(width, style, dash = null, dashOffset = 0) {
    traceCenterlinePath();
    ctx.lineWidth = width;
    ctx.strokeStyle = style;
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash || []);
    ctx.lineDashOffset = dashOffset;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawLagoonAndIsland(state) {
    const gradient = ctx.createLinearGradient(WORLD.minX, WORLD.minY, WORLD.maxX, WORLD.maxY);
    gradient.addColorStop(0, '#12708a');
    gradient.addColorStop(0.55, '#0c5872');
    gradient.addColorStop(1, '#083b4c');
    ctx.fillStyle = gradient;
    ctx.fillRect(WORLD.minX - 900, WORLD.minY - 900, 4400, 3600);
    // Sun glitter on the water: seeded sparkles that shimmer slowly.
    ctx.fillStyle = 'rgba(255, 214, 150, 0.35)';
    for (let i = 0; i < 130; i++) {
      const x = ((i * 733) % 2600) - 60;
      const y = ((i * 389) % 1800) - 40;
      const twinkle = 0.5 + 0.5 * Math.sin(state.wallTime * 1.7 + i * 1.31);
      ctx.globalAlpha = 0.12 + twinkle * 0.3;
      ctx.fillRect(x, y, 14 + twinkle * 16, 2.4);
    }
    ctx.globalAlpha = 1;
    // The island itself: a fat sand stroke under the circuit, then grass.
    strokeCenterline(TRACK_HALF_WIDTH * 2 + 300, '#e8c98a');
    strokeCenterline(TRACK_HALF_WIDTH * 2 + 238, '#f4dcab');
    strokeCenterline(TRACK_HALF_WIDTH * 2 + 150, '#58a65a');
    strokeCenterline(TRACK_HALF_WIDTH * 2 + 96, '#67b866');
  }

  function drawSandbarShortcut(state) {
    ctx.save();
    ctx.translate(SANDBAR.x, SANDBAR.y);
    ctx.rotate(SANDBAR.angle);
    const gradient = ctx.createRadialGradient(0, 0, 30, 0, 0, SANDBAR.rx);
    gradient.addColorStop(0, '#f7e3ae');
    gradient.addColorStop(0.8, '#eecf8e');
    gradient.addColorStop(1, 'rgba(238, 207, 142, 0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.ellipse(0, 0, SANDBAR.rx, SANDBAR.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    // Chevron arrows painted on the sand: the shortcut advertises itself.
    ctx.fillStyle = 'rgba(180, 110, 40, 0.55)';
    for (const offset of [-150, -50, 50, 150]) {
      ctx.beginPath();
      ctx.moveTo(offset - 26, -34);
      ctx.lineTo(offset + 22, 0);
      ctx.lineTo(offset - 26, 34);
      ctx.lineTo(offset - 6, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // A wooden sign at the entry, for the racers who look.
    ctx.save();
    ctx.translate(SANDBAR.x - 250, SANDBAR.y + 150);
    ctx.rotate(-0.35);
    ctx.fillStyle = '#7a4d26';
    ctx.fillRect(-4, 0, 8, 44);
    ctx.fillStyle = '#a86f36';
    roundRect(-64, -34, 128, 36, 6);
    ctx.fill();
    ctx.fillStyle = '#fff3d6';
    ctx.font = `bold 19px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('SHORTCUT →', 0, -10);
    ctx.restore();
  }

  function drawCircuitAsphaltAndKerbs(state) {
    // Red-and-white kerbs: a white ribbon with coral dashes over it,
    // mostly covered by asphalt so only the edges show.
    strokeCenterline(TRACK_HALF_WIDTH * 2 + 34, '#f6f1e7');
    strokeCenterline(TRACK_HALF_WIDTH * 2 + 34, '#e8503f', [52, 52]);
    const asphalt = ctx.createLinearGradient(0, 0, 0, 1700);
    asphalt.addColorStop(0, '#454e63');
    asphalt.addColorStop(1, '#39415a');
    strokeCenterline(TRACK_HALF_WIDTH * 2, asphalt);
    // The dashed centre line gives the racing line its read at speed.
    ctx.save();
    ctx.globalAlpha = 0.85;
    strokeCenterline(5, '#ffd9a0', [34, 40]);
    ctx.restore();
    drawDirectionChevrons(state);
  }

  function drawDirectionChevrons(state) {
    ctx.fillStyle = 'rgba(255, 217, 160, 0.5)';
    for (let i = 40; i < SAMPLE_COUNT; i += 90) {
      const p = CENTERLINE[i];
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(-12, -20);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-12, 20);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  function drawStartFinishLineAndGrid(state) {
    const line = pointAtProgress(0, 0);
    ctx.save();
    ctx.translate(line.x, line.y);
    ctx.rotate(line.angle);
    // Chequered line across the full width of the track.
    const rows = 3, cols = 10, cellW = 16, cellH = (TRACK_HALF_WIDTH * 2) / cols;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 ? '#14141c' : '#ffffff';
        ctx.fillRect(-rows * cellW / 2 + r * cellW, -TRACK_HALF_WIDTH + c * cellH, cellW, cellH);
      }
    }
    ctx.restore();
    // Grid slots painted exactly where the karts line up behind the line.
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 4;
    for (let slot = 0; slot < 8; slot++) {
      const row = Math.floor(slot / 2), col = slot % 2;
      const spot = pointAtProgress(-14 - row * 9, col === 0 ? -52 : 52);
      ctx.save();
      ctx.translate(spot.x, spot.y);
      ctx.rotate(spot.angle);
      ctx.strokeRect(-32, -25, 64, 50);
      ctx.restore();
    }
  }

  // The gantry hangs over the finish line, drawn after the karts so they
  // pass underneath its banner like a real start arch.
  function drawFinishGantryOverhead(state) {
    const line = pointAtProgress(0, 0);
    ctx.save();
    ctx.translate(line.x, line.y);
    ctx.rotate(line.angle);
    ctx.fillStyle = 'rgba(10, 10, 26, 0.30)';
    roundRect(-14, -TRACK_HALF_WIDTH - 18, 46, TRACK_HALF_WIDTH * 2 + 36, 10);
    ctx.fill();
    ctx.fillStyle = '#5b3a1e';
    ctx.fillRect(-8, -TRACK_HALF_WIDTH - 58, 16, 58);
    ctx.fillRect(-8, TRACK_HALF_WIDTH, 16, 58);
    const bannerGradient = ctx.createLinearGradient(0, -TRACK_HALF_WIDTH - 20, 0, TRACK_HALF_WIDTH + 20);
    bannerGradient.addColorStop(0, '#ff7a29');
    bannerGradient.addColorStop(0.5, '#ffb75e');
    bannerGradient.addColorStop(1, '#ff7a29');
    ctx.fillStyle = bannerGradient;
    roundRect(-23, -TRACK_HALF_WIDTH - 20, 46, TRACK_HALF_WIDTH * 2 + 40, 10);
    ctx.fill();
    ctx.strokeStyle = '#fff3d6';
    ctx.lineWidth = 3;
    roundRect(-23, -TRACK_HALF_WIDTH - 20, 46, TRACK_HALF_WIDTH * 2 + 40, 10);
    ctx.stroke();
    ctx.save();
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = '#4a1e05';
    ctx.font = `900 27px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('★ EMBER ISLES KART CUP ★', 0, 10);
    ctx.restore();
    ctx.restore();
  }

  function drawBoostPads(state) {
    for (const pad of state.pads) {
      ctx.save();
      ctx.translate(pad.x, pad.y);
      ctx.rotate(pad.angle);
      const pulse = 0.75 + 0.25 * Math.sin(state.wallTime * 6);
      ctx.fillStyle = `rgba(255, 122, 41, ${0.85 * pulse})`;
      roundRect(-46, -52, 92, 104, 14);
      ctx.fill();
      ctx.fillStyle = '#fff3d6';
      for (const offset of [-26, 4, 34]) {
        ctx.beginPath();
        ctx.moveTo(offset + 16, 0);
        ctx.lineTo(offset - 12, -34);
        ctx.lineTo(offset - 2, 0);
        ctx.lineTo(offset - 12, 34);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawIslandDecorations(state) {
    for (const item of state.decor) {
      ctx.save();
      ctx.translate(item.x, item.y);
      ctx.scale(item.size, item.size);
      if (item.kind === 'palm') drawPalmTree(item, state.wallTime);
      else if (item.kind === 'lantern') drawFestivalLantern(item, state.wallTime);
      else if (item.kind === 'rock') drawLagoonRock(item);
      else drawBeachUmbrella(item);
      ctx.restore();
    }
  }

  function drawPalmTree(item, wallTime) {
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(10, 12, 30, 12, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#8a5a30';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(6, -16, 14, -30);
    ctx.stroke();
    const sway = Math.sin(wallTime * 1.2 + item.sway) * 0.06;
    ctx.strokeStyle = '#2e8b47';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2 + sway;
      ctx.beginPath();
      ctx.moveTo(14, -30);
      ctx.quadraticCurveTo(
        14 + Math.cos(angle) * 26, -30 + Math.sin(angle) * 14 - 8,
        14 + Math.cos(angle) * 44, -30 + Math.sin(angle) * 24 + 6,
      );
      ctx.stroke();
    }
    ctx.fillStyle = '#6b4423';
    ctx.beginPath();
    ctx.arc(10, -27, 5, 0, Math.PI * 2);
    ctx.arc(19, -25, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawFestivalLantern(item, wallTime) {
    const glow = 0.7 + 0.3 * Math.sin(wallTime * 2.4 + item.sway * 3);
    ctx.fillStyle = '#5b3a1e';
    ctx.fillRect(-2.5, -6, 5, 30);
    const halo = ctx.createRadialGradient(0, -16, 2, 0, -16, 42);
    halo.addColorStop(0, `rgba(255, 196, 96, ${0.75 * glow})`);
    halo.addColorStop(1, 'rgba(255, 196, 96, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, -16, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = item.hue > 0.5 ? '#ff9d4d' : '#ffd166';
    ctx.beginPath();
    ctx.ellipse(0, -16, 11, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(122, 46, 5, 0.6)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, -16, 6, 14, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawLagoonRock(item) {
    ctx.fillStyle = '#7d8798';
    ctx.beginPath();
    ctx.moveTo(-22, 10);
    ctx.lineTo(-12, -14);
    ctx.lineTo(8, -20);
    ctx.lineTo(24, -2);
    ctx.lineTo(18, 12);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#98a2b5';
    ctx.beginPath();
    ctx.moveTo(-12, -14);
    ctx.lineTo(8, -20);
    ctx.lineTo(12, -4);
    ctx.lineTo(-4, 0);
    ctx.closePath();
    ctx.fill();
  }

  function drawBeachUmbrella(item) {
    const colors = ['#ff6a7a', '#37c8e8', '#ffd166', '#69d95f'];
    const color = colors[Math.floor(item.hue * colors.length) % colors.length];
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.ellipse(12, 12, 30, 11, 0.4, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#fff6e3' : color;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 30, (i / 6) * Math.PI * 2, ((i + 1) / 6) * Math.PI * 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#5b3a1e';
    ctx.beginPath();
    ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawKelpSlicks(state) {
    for (const slick of state.hazards) {
      ctx.save();
      ctx.translate(slick.x, slick.y);
      ctx.fillStyle = 'rgba(24, 60, 28, 0.88)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 34, 25, slick.age * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(126, 224, 106, 0.8)';
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(-12 + i * 12, Math.sin(slick.age * 2 + i) * 5, 8, 0.3, Math.PI - 0.3);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawItemBoxes(state) {
    for (const box of state.boxes) {
      if (!box.active) continue;
      const bob = Math.sin(state.wallTime * 3.2 + box.bobPhase) * 5;
      ctx.save();
      ctx.translate(box.x, box.y + bob);
      const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, 46);
      halo.addColorStop(0, 'rgba(255, 225, 77, 0.55)');
      halo.addColorStop(1, 'rgba(255, 225, 77, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, 46, 0, Math.PI * 2);
      ctx.fill();
      ctx.rotate(Math.sin(state.wallTime * 2 + box.bobPhase) * 0.22);
      const gradient = ctx.createLinearGradient(-20, -20, 20, 20);
      gradient.addColorStop(0, '#ffe14d');
      gradient.addColorStop(0.55, '#ffb75e');
      gradient.addColorStop(1, '#ff7a29');
      ctx.fillStyle = gradient;
      roundRect(-21, -21, 42, 42, 9);
      ctx.fill();
      ctx.strokeStyle = '#fff3d6';
      ctx.lineWidth = 3.5;
      roundRect(-21, -21, 42, 42, 9);
      ctx.stroke();
      ctx.fillStyle = '#7a2e05';
      ctx.font = `900 30px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', 0, 2);
      ctx.restore();
    }
    ctx.textBaseline = 'alphabetic';
  }

  function drawSeekerSparks(state) {
    for (const spark of state.projectiles) {
      const halo = ctx.createRadialGradient(spark.x, spark.y, 2, spark.x, spark.y, 40);
      halo.addColorStop(0, 'rgba(255, 240, 160, 0.95)');
      halo.addColorStop(0.4, 'rgba(255, 196, 64, 0.65)');
      halo.addColorStop(1, 'rgba(255, 150, 40, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(spark.x, spark.y, 40, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fffbe8';
      ctx.beginPath();
      ctx.arc(spark.x, spark.y, 11, 0, Math.PI * 2);
      ctx.fill();
      // A warning ring on the target: the hit reads before it lands.
      if (spark.target) {
        ctx.strokeStyle = `rgba(255, 80, 60, ${0.55 + 0.45 * Math.sin(state.wallTime * 10)})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(spark.target.x, spark.target.y, 44, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  function drawAllKarts(state) {
    const sorted = [...state.karts].sort((a, b) => a.y - b.y);
    for (const kart of sorted) drawKart(kart, state);
  }

  function drawKart(kart, state) {
    ctx.save();
    ctx.translate(kart.x, kart.y);
    // Soft shadow first, unrotated.
    ctx.fillStyle = 'rgba(10, 10, 26, 0.35)';
    ctx.beginPath();
    ctx.ellipse(5, 10, 34, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(kart.heading);

    if (kart.boostTime > 0) drawBoostFlames(kart, state.wallTime);
    if (kart.drifting) drawDriftSparks(kart, state.wallTime);

    // Wheels, front pair turned by the steering.
    ctx.fillStyle = '#17171f';
    for (const [wx, wy, front] of [[17, -21, 1], [17, 21, 1], [-17, -22, 0], [-17, 22, 0]]) {
      ctx.save();
      ctx.translate(wx, wy);
      if (front) ctx.rotate(kart.steerVisual * 0.45);
      roundRect(-10, -6.5, 20, 13, 5);
      ctx.fill();
      ctx.fillStyle = '#4a4a58';
      roundRect(-4, -3, 8, 6, 3);
      ctx.fill();
      ctx.fillStyle = '#17171f';
      ctx.restore();
    }

    // Body: nose cone, side pods, cockpit, rear spoiler.
    ctx.fillStyle = kart.color;
    ctx.beginPath();
    ctx.moveTo(34, 0);
    ctx.quadraticCurveTo(30, -15, 12, -17);
    ctx.lineTo(-22, -19);
    ctx.quadraticCurveTo(-32, -10, -32, 0);
    ctx.quadraticCurveTo(-32, 10, -22, 19);
    ctx.lineTo(12, 17);
    ctx.quadraticCurveTo(30, 15, 34, 0);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = kart.accent;
    roundRect(-30, -25, 12, 50, 5); // spoiler wing
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    roundRect(8, -6, 22, 12, 6); // nose stripe
    ctx.fill();
    ctx.fillStyle = '#23232e';
    ctx.beginPath();
    ctx.ellipse(-4, 0, 15, 13, 0, 0, Math.PI * 2); // cockpit
    ctx.fill();
    // Driver: helmet with a racing stripe, shoulders in team colour.
    ctx.fillStyle = kart.accent;
    ctx.beginPath();
    ctx.ellipse(-8, 0, 10, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-2, 0, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = kart.color;
    ctx.beginPath();
    ctx.arc(-2, 0, 9.5, -0.62, 0.62);
    ctx.lineTo(-2, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#23232e';
    roundRect(2, -6, 7, 12, 3); // visor
    ctx.fill();
    // Number roundel on the nose.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(20, 0, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#23232e';
    ctx.font = `900 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(kart.number), 20, 1);
    ctx.textBaseline = 'alphabetic';

    if (kart.shieldTime > 0) {
      const pulse = 1 + Math.sin(state.wallTime * 5) * 0.05;
      ctx.strokeStyle = 'rgba(77, 216, 255, 0.9)';
      ctx.lineWidth = 4;
      ctx.fillStyle = 'rgba(77, 216, 255, 0.16)';
      ctx.beginPath();
      ctx.arc(0, 0, 46 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    // Name tag: YOU in orange under the kart with a bouncing arrow
    // pointing up at it, rivals small above theirs.
    ctx.save();
    ctx.translate(kart.x, kart.y + (kart.isPlayer ? 56 : -52));
    ctx.textAlign = 'center';
    if (kart.isPlayer) {
      const bounce = Math.abs(Math.sin(state.wallTime * 4)) * 7;
      ctx.fillStyle = '#ff7a29';
      ctx.beginPath();
      ctx.moveTo(0, -34 + bounce);
      ctx.lineTo(-11, -18 + bounce);
      ctx.lineTo(11, -18 + bounce);
      ctx.closePath();
      ctx.fill();
      ctx.font = `900 21px ${FONT}`;
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(20,10,4,0.85)';
      ctx.strokeText('YOU', 0, 8);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('YOU', 0, 8);
    } else {
      ctx.font = `700 14px ${FONT}`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(10,16,26,0.75)';
      ctx.strokeText(kart.name, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(kart.name, 0, 0);
    }
    ctx.restore();
  }

  function drawBoostFlames(kart, wallTime) {
    const flicker = 0.8 + Math.random() * 0.45;
    for (const side of [-11, 11]) {
      const gradient = ctx.createLinearGradient(-30, side, -30 - 62 * flicker, side);
      gradient.addColorStop(0, 'rgba(255, 240, 180, 0.95)');
      gradient.addColorStop(0.4, 'rgba(255, 150, 50, 0.85)');
      gradient.addColorStop(1, 'rgba(255, 70, 30, 0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(-30, side - 8);
      ctx.lineTo(-30 - 64 * flicker, side);
      ctx.lineTo(-30, side + 8);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawDriftSparks(kart, wallTime) {
    // Blue sparks while charging, orange at full tier: the boost reads.
    const tier = kart.driftCharge >= 2 ? 2 : kart.driftCharge >= 1 ? 1 : 0;
    const color = tier === 2 ? '#ff9d2e' : tier === 1 ? '#4dd8ff' : '#cfe8ff';
    ctx.fillStyle = color;
    for (let i = 0; i < 7; i++) {
      const back = -18 - Math.random() * 26;
      const side = (Math.random() > 0.5 ? 1 : -1) * (16 + Math.random() * 12);
      ctx.globalAlpha = 0.55 + Math.random() * 0.45;
      ctx.beginPath();
      ctx.arc(back, side, 2.4 + Math.random() * 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawParticles(state) {
    for (const particle of state.particles) {
      ctx.globalAlpha = Math.max(0, particle.life / particle.maxLife);
      ctx.fillStyle = particle.color;
      if (particle.shape === 'confetti') {
        ctx.save();
        ctx.translate(particle.x, particle.y);
        ctx.rotate(particle.rotation);
        ctx.fillRect(-5, -2.5, 10, 5);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawScreenVignette() {
    const gradient = ctx.createRadialGradient(
      VIEW_WIDTH / 2, VIEW_HEIGHT / 2, VIEW_HEIGHT * 0.42,
      VIEW_WIDTH / 2, VIEW_HEIGHT / 2, VIEW_HEIGHT * 0.95,
    );
    gradient.addColorStop(0, 'rgba(20, 8, 40, 0)');
    gradient.addColorStop(1, 'rgba(20, 8, 40, 0.34)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  }

  function hudPanel(x, y, w, h) {
    ctx.fillStyle = 'rgba(14, 10, 36, 0.72)';
    roundRect(x, y, w, h, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 183, 94, 0.55)';
    ctx.lineWidth = 2;
    roundRect(x, y, w, h, 14);
    ctx.stroke();
  }

  function drawRaceHud(state) {
    const player = state.player;
    ctx.textAlign = 'left';
    // Lap counter, top-left, huge.
    hudPanel(18, 16, 252, 104);
    ctx.fillStyle = '#ffd9a0';
    ctx.font = `800 19px ${FONT}`;
    ctx.fillText('LAP', 38, 46);
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 58px ${FONT}`;
    ctx.fillText(`${Math.min(player.lap, 3)}/3`, 36, 106);
    ctx.font = `700 21px ${FONT}`;
    ctx.fillStyle = '#cfe8ff';
    ctx.fillText(formatRaceTime(state.raceTime), 168, 74);
    ctx.font = `600 15px ${FONT}`;
    ctx.fillStyle = '#9fb8d8';
    ctx.fillText(player.bestLap === Infinity ? 'BEST --:--.-' : `BEST ${formatRaceTime(player.bestLap)}`, 168, 100);

    // Position, top-right, huge, with the live standings under it.
    hudPanel(VIEW_WIDTH - 270, 16, 252, 104);
    ctx.fillStyle = '#ffd9a0';
    ctx.font = `800 19px ${FONT}`;
    ctx.fillText('POS', VIEW_WIDTH - 250, 46);
    ctx.fillStyle = player.place === 1 ? '#ffe14d' : '#ffffff';
    ctx.font = `900 58px ${FONT}`;
    ctx.fillText(`${player.place}/8`, VIEW_WIDTH - 252, 106);
    ctx.font = `900 30px ${FONT}`;
    ctx.fillStyle = '#ffb75e';
    ctx.fillText(ordinalSuffix(player.place), VIEW_WIDTH - 128, 106);
    if (state.mode !== 'results') drawStandingsList(state);
    if (state.mode === 'results') { drawTutorialHints(state); return; }

    // Item slot and speed, bottom-right.
    hudPanel(VIEW_WIDTH - 270, VIEW_HEIGHT - 148, 252, 130);
    ctx.fillStyle = '#ffd9a0';
    ctx.font = `800 17px ${FONT}`;
    ctx.fillText('ITEM  [E / CLICK]', VIEW_WIDTH - 250, VIEW_HEIGHT - 118);
    drawItemSlot(state, VIEW_WIDTH - 196, VIEW_HEIGHT - 84);
    const kmh = Math.round(speedOf(player) * 0.34);
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 40px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(String(kmh), VIEW_WIDTH - 76, VIEW_HEIGHT - 62);
    ctx.font = `700 16px ${FONT}`;
    ctx.fillStyle = '#9fb8d8';
    ctx.fillText('km/h', VIEW_WIDTH - 34, VIEW_HEIGHT - 62);
    ctx.textAlign = 'left';
    if (player.drifting || player.driftCharge > 0) drawDriftMeter(state);

    if (player.wrongWay && state.mode === 'racing') {
      ctx.fillStyle = `rgba(255, 70, 50, ${0.65 + 0.35 * Math.sin(state.wallTime * 8)})`;
      ctx.font = `900 44px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('⚠ WRONG WAY ⚠', VIEW_WIDTH / 2, 92);
      ctx.textAlign = 'left';
    }
    drawTutorialHints(state);
  }

  function drawStandingsList(state) {
    const x = VIEW_WIDTH - 270, y = 132;
    hudPanel(x, y, 252, 8 * 27 + 16);
    ctx.font = `700 18px ${FONT}`;
    state.standings.forEach((kart, i) => {
      const rowY = y + 32 + i * 27;
      ctx.fillStyle = kart.color;
      ctx.beginPath();
      ctx.arc(x + 24, rowY - 6, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = kart.isPlayer ? '#ffb75e' : '#e8eef8';
      ctx.font = kart.isPlayer ? `900 19px ${FONT}` : `700 18px ${FONT}`;
      ctx.fillText(`${i + 1}. ${kart.name}`, x + 42, rowY);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#9fb8d8';
      ctx.font = `600 15px ${FONT}`;
      ctx.fillText(kart.finished ? 'FIN' : `L${Math.min(kart.lap, 3)}`, x + 232, rowY);
      ctx.textAlign = 'left';
    });
  }

  function drawItemSlot(state, cx, cy) {
    const player = state.player;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    roundRect(-40, -40, 80, 80, 14);
    ctx.fill();
    ctx.strokeStyle = player.item ? ITEMS[player.item].color : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 3.5;
    roundRect(-40, -40, 80, 80, 14);
    ctx.stroke();
    if (player.itemRoulette > 0) {
      const icons = ['flame', 'bubble', 'spark', 'kelp'];
      const icon = icons[Math.floor(state.wallTime * 14) % icons.length];
      drawItemIcon(icon, '#ffffff', 1);
    } else if (player.item) {
      drawItemIcon(ITEMS[player.item].icon, ITEMS[player.item].color, 1);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.font = `900 34px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('?', 0, 12);
    }
    ctx.restore();
    if (player.item) {
      ctx.fillStyle = ITEMS[player.item].color;
      ctx.font = `900 19px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(ITEMS[player.item].label, cx, cy + 64);
      ctx.textAlign = 'left';
    }
  }

  function drawItemIcon(icon, color, scale) {
    ctx.save();
    ctx.scale(scale, scale);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    if (icon === 'flame') {
      ctx.beginPath();
      ctx.moveTo(0, -28);
      ctx.quadraticCurveTo(20, -6, 15, 12);
      ctx.quadraticCurveTo(11, 27, 0, 27);
      ctx.quadraticCurveTo(-11, 27, -15, 12);
      ctx.quadraticCurveTo(-20, -6, 0, -28);
      ctx.fill();
      ctx.fillStyle = '#fff3d6';
      ctx.beginPath();
      ctx.ellipse(0, 13, 7, 11, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (icon === 'bubble') {
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.arc(0, 0, 25, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 25, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.ellipse(-9, -11, 7, 4.5, -0.7, 0, Math.PI * 2);
      ctx.fill();
    } else if (icon === 'spark') {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        const radius = i % 2 ? 11 : 27;
        const px = Math.cos(angle) * radius, py = Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fffbe8';
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      for (const offset of [-14, 0, 14]) {
        ctx.beginPath();
        ctx.moveTo(offset, 24);
        ctx.quadraticCurveTo(offset - 12, 4, offset + 4, -12);
        ctx.quadraticCurveTo(offset + 14, -22, offset + 6, -28);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawDriftMeter(state) {
    const player = state.player;
    const w = 300, x = VIEW_WIDTH / 2 - w / 2, y = VIEW_HEIGHT - 64;
    hudPanel(x - 14, y - 34, w + 28, 62);
    ctx.fillStyle = '#ffd9a0';
    ctx.font = `800 16px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(player.driftCharge >= 2 ? 'DRIFT BOOST READY — RELEASE!' : 'DRIFTING…', VIEW_WIDTH / 2, y - 12);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    roundRect(x, y, w, 16, 8);
    ctx.fill();
    const fill = Math.min(1, player.driftCharge / 2);
    ctx.fillStyle = player.driftCharge >= 2 ? '#ff9d2e' : player.driftCharge >= 1 ? '#4dd8ff' : '#cfe8ff';
    if (fill > 0) {
      roundRect(x, y, w * fill, 16, 8);
      ctx.fill();
    }
    ctx.textAlign = 'left';
  }

  function drawMinimap(state) {
    const w = 252, h = 178, x = 18, y = VIEW_HEIGHT - h - 18;
    hudPanel(x, y, w, h);
    const scaleX = (w - 28) / (WORLD.maxX - WORLD.minX);
    const scaleY = (h - 28) / (WORLD.maxY - WORLD.minY);
    const scale = Math.min(scaleX, scaleY);
    const ox = x + w / 2 - ((WORLD.minX + WORLD.maxX) / 2) * scale;
    const oy = y + h / 2 - ((WORLD.minY + WORLD.maxY) / 2) * scale;
    ctx.beginPath();
    CENTERLINE.forEach((p, i) => {
      const px = ox + p.x * scale, py = oy + p.y * scale;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.lineWidth = 13;
    ctx.strokeStyle = '#e8c98a';
    ctx.stroke();
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#454e63';
    ctx.stroke();
    // Finish tick and the sandbar, so the shortcut is on the map too.
    const finish = CENTERLINE[0];
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(ox + finish.x * scale - 2, oy + finish.y * scale - 8, 4, 16);
    ctx.fillStyle = 'rgba(255, 183, 94, 0.85)';
    ctx.beginPath();
    ctx.ellipse(ox + SANDBAR.x * scale, oy + SANDBAR.y * scale, SANDBAR.rx * scale, SANDBAR.ry * scale, SANDBAR.angle, 0, Math.PI * 2);
    ctx.fill();
    for (const kart of state.karts) {
      ctx.fillStyle = kart.color;
      ctx.strokeStyle = kart.isPlayer ? '#ffffff' : 'rgba(0,0,0,0.5)';
      ctx.lineWidth = kart.isPlayer ? 3 : 1.5;
      ctx.beginPath();
      ctx.arc(ox + kart.x * scale, oy + kart.y * scale, kart.isPlayer ? 8 : 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  function drawTutorialHints(state) {
    if (state.mode !== 'racing' || state.raceTime > 14) return;
    const alpha = state.raceTime > 11 ? (14 - state.raceTime) / 3 : 1;
    ctx.save();
    ctx.globalAlpha = alpha;
    hudPanel(VIEW_WIDTH / 2 - 330, VIEW_HEIGHT - 58, 660, 44);
    ctx.fillStyle = '#e8eef8';
    ctx.font = `700 19px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('WASD / ARROWS drive · SHIFT drift · E or CLICK use item · P pause', VIEW_WIDTH / 2, VIEW_HEIGHT - 30);
    ctx.restore();
    ctx.textAlign = 'left';
  }

  function drawTitleScreen(state) {
    ctx.fillStyle = 'rgba(16, 8, 40, 0.42)';
    ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
    ctx.textAlign = 'center';
    ctx.font = `900 92px ${FONT}`;
    ctx.lineWidth = 14;
    ctx.strokeStyle = 'rgba(74, 30, 5, 0.9)';
    ctx.strokeText('EMBER ISLES', VIEW_WIDTH / 2, 128);
    const gradient = ctx.createLinearGradient(0, 50, 0, 140);
    gradient.addColorStop(0, '#ffe9b0');
    gradient.addColorStop(0.55, '#ffb75e');
    gradient.addColorStop(1, '#ff7a29');
    ctx.fillStyle = gradient;
    ctx.fillText('EMBER ISLES', VIEW_WIDTH / 2, 128);
    ctx.font = `900 54px ${FONT}`;
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(8, 40, 60, 0.9)';
    ctx.strokeText('K A R T   C U P', VIEW_WIDTH / 2, 192);
    ctx.fillStyle = '#bfeaff';
    ctx.fillText('K A R T   C U P', VIEW_WIDTH / 2, 192);
    ctx.font = `700 23px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText('8 karts · 3 laps · drift-boosts · comeback items · one sandbar shortcut', VIEW_WIDTH / 2, 238);

    // The grid line-up: every rival, named, in their colours.
    const startX = VIEW_WIDTH / 2 - 7 * 62;
    state.karts.forEach((kart, i) => {
      const cx = startX + i * 124;
      const cy = 330 + Math.sin(state.wallTime * 2.2 + i) * 5;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1.25, 1.25);
      ctx.rotate(-Math.PI / 2);
      drawKartBodyOnly(kart);
      ctx.restore();
      ctx.font = `900 18px ${FONT}`;
      ctx.fillStyle = kart.isPlayer ? '#ffb75e' : '#ffffff';
      ctx.fillText(kart.name, cx, cy + 72);
    });

    drawMenuButton(state, VIEW_WIDTH / 2 - 170, 452, 340, 72, '▶  START RACE');
    ctx.font = `700 20px ${FONT}`;
    ctx.fillStyle = '#e8eef8';
    ctx.fillText('WASD / ARROWS drive · SHIFT or SPACE drift · E or CLICK item · P pause · M mute', VIEW_WIDTH / 2, 578);
    ctx.font = `600 18px ${FONT}`;
    ctx.fillStyle = '#ffd9a0';
    ctx.fillText('Hold a drift to charge blue, then orange sparks — release for the boost. Cross the sandbar boosted or crawl.', VIEW_WIDTH / 2, 612);
    ctx.textAlign = 'left';
  }

  function drawKartBodyOnly(kart) {
    ctx.fillStyle = kart.color;
    ctx.beginPath();
    ctx.moveTo(34, 0);
    ctx.quadraticCurveTo(30, -15, 12, -17);
    ctx.lineTo(-22, -19);
    ctx.quadraticCurveTo(-32, -10, -32, 0);
    ctx.quadraticCurveTo(-32, 10, -22, 19);
    ctx.lineTo(12, 17);
    ctx.quadraticCurveTo(30, 15, 34, 0);
    ctx.fill();
    ctx.fillStyle = kart.accent;
    roundRect(-30, -25, 12, 50, 5);
    ctx.fill();
    ctx.fillStyle = '#23232e';
    ctx.beginPath();
    ctx.ellipse(-4, 0, 15, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-2, 0, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = kart.color;
    ctx.beginPath();
    ctx.arc(-2, 0, 9.5, -0.62, 0.62);
    ctx.lineTo(-2, 0);
    ctx.closePath();
    ctx.fill();
  }

  function drawMenuButton(state, x, y, w, h, label) {
    const hover = state.mouse.x >= x && state.mouse.x <= x + w && state.mouse.y >= y && state.mouse.y <= y + h;
    const gradient = ctx.createLinearGradient(0, y, 0, y + h);
    gradient.addColorStop(0, hover ? '#ffc06a' : '#ffb75e');
    gradient.addColorStop(1, hover ? '#ff8a3d' : '#ff7a29');
    ctx.fillStyle = gradient;
    roundRect(x, y, w, h, 18);
    ctx.fill();
    ctx.strokeStyle = '#fff3d6';
    ctx.lineWidth = 3.5;
    roundRect(x, y, w, h, 18);
    ctx.stroke();
    ctx.fillStyle = '#4a1e05';
    ctx.font = `900 34px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(label, x + w / 2, y + h / 2 + 12);
    state.buttons.push({ x, y, w, h, action: label.includes('START') ? 'start' : 'again' });
  }

  function drawCountdownLights(state) {
    const step = state.countdownStep; // 3, 2, 1, then GO
    ctx.textAlign = 'center';
    for (let i = 0; i < 3; i++) {
      const lit = step <= 3 - i;
      ctx.fillStyle = 'rgba(14, 10, 36, 0.8)';
      ctx.beginPath();
      ctx.arc(VIEW_WIDTH / 2 + (i - 1) * 92, 128, 38, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = lit ? (step === 0 ? '#69d95f' : '#ff5040') : 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.arc(VIEW_WIDTH / 2 + (i - 1) * 92, 128, 29, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.font = `900 110px ${FONT}`;
    ctx.lineWidth = 14;
    ctx.strokeStyle = 'rgba(20,10,4,0.85)';
    const label = step === 0 ? 'GO!' : String(step);
    ctx.strokeText(label, VIEW_WIDTH / 2, 300);
    ctx.fillStyle = step === 0 ? '#69d95f' : '#ffffff';
    ctx.fillText(label, VIEW_WIDTH / 2, 300);
    hudPanel(VIEW_WIDTH / 2 - 330, VIEW_HEIGHT - 108, 660, 46);
    ctx.font = `700 22px ${FONT}`;
    ctx.fillStyle = '#ffd9a0';
    ctx.fillText('Hold W / ↑ to launch — you start 8th, the comeback is yours', VIEW_WIDTH / 2, VIEW_HEIGHT - 78);
    ctx.textAlign = 'left';
  }

  function drawPausedOverlay(state) {
    ctx.fillStyle = 'rgba(12, 8, 34, 0.66)';
    ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 64px ${FONT}`;
    ctx.fillText('PAUSED', VIEW_WIDTH / 2, 300);
    ctx.font = `700 23px ${FONT}`;
    ctx.fillStyle = '#ffd9a0';
    ctx.fillText('P or ESC resume · R restart race · M mute', VIEW_WIDTH / 2, 352);
    ctx.fillStyle = '#e8eef8';
    ctx.font = `600 20px ${FONT}`;
    ctx.fillText('Drift with SHIFT through corners, release on orange sparks for the big boost.', VIEW_WIDTH / 2, 398);
    ctx.fillText('The sandbar shortcut is fast only while boosting. Items favour whoever is behind.', VIEW_WIDTH / 2, 430);
    ctx.textAlign = 'left';
  }

  function drawResultsPodium(state) {
    ctx.fillStyle = 'rgba(12, 8, 34, 0.55)';
    ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
    drawResultsConfetti(state);
    ctx.textAlign = 'center';
    const playerPlace = state.player.place;
    ctx.font = `900 66px ${FONT}`;
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(20,10,4,0.85)';
    const headline = playerPlace === 1 ? '🏆 YOU WIN THE CUP!' : `FINISHED ${playerPlace}${ordinalSuffix(playerPlace).toUpperCase()}`;
    ctx.strokeText(headline, VIEW_WIDTH / 2, 96);
    ctx.fillStyle = playerPlace === 1 ? '#ffe14d' : '#ffffff';
    ctx.fillText(headline, VIEW_WIDTH / 2, 96);

    // Podium blocks with the top three karts on them.
    const podiumOrder = [state.standings[1], state.standings[0], state.standings[2]];
    const heights = [86, 128, 62];
    const labels = ['2', '1', '3'];
    podiumOrder.forEach((kart, i) => {
      if (!kart) return;
      const cx = VIEW_WIDTH / 2 + (i - 1) * 190;
      const baseY = 352;
      ctx.fillStyle = i === 1 ? '#ffb75e' : i === 0 ? '#c9d4e4' : '#d89a62';
      roundRect(cx - 82, baseY - heights[i], 164, heights[i], 10);
      ctx.fill();
      ctx.fillStyle = 'rgba(20,10,4,0.75)';
      ctx.font = `900 52px ${FONT}`;
      ctx.fillText(labels[i], cx, baseY - heights[i] / 2 + 18);
      ctx.save();
      ctx.translate(cx, baseY - heights[i] - 46);
      ctx.scale(1.35, 1.35);
      ctx.rotate(-Math.PI / 2);
      drawKartBodyOnly(kart);
      ctx.restore();
      ctx.font = `900 22px ${FONT}`;
      ctx.fillStyle = kart.isPlayer ? '#ffb75e' : '#ffffff';
      ctx.fillText(kart.name, cx, baseY - heights[i] - 104);
    });

    // Full results table.
    const tableX = VIEW_WIDTH / 2 - 320, tableY = 386;
    hudPanel(tableX, tableY, 640, 8 * 30 + 18);
    state.standings.forEach((kart, i) => {
      const rowY = tableY + 36 + i * 30;
      ctx.fillStyle = kart.color;
      ctx.beginPath();
      ctx.arc(tableX + 34, rowY - 7, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.font = kart.isPlayer ? `900 21px ${FONT}` : `700 20px ${FONT}`;
      ctx.fillStyle = kart.isPlayer ? '#ffb75e' : '#e8eef8';
      ctx.fillText(`${i + 1}. ${kart.name}`, tableX + 56, rowY);
      ctx.textAlign = 'right';
      ctx.font = `600 18px ${FONT}`;
      ctx.fillStyle = '#cfe8ff';
      const detail = kart.finishTime
        ? formatRaceTime(kart.finishTime)
        : `lap ${Math.min(kart.lap, 3)}/3`;
      ctx.fillText(detail, tableX + 470, rowY);
      ctx.fillStyle = '#9fb8d8';
      ctx.fillText(kart.bestLap === Infinity ? '' : `best ${formatRaceTime(kart.bestLap)}`, tableX + 612, rowY);
      ctx.textAlign = 'center';
    });
    drawMenuButton(state, VIEW_WIDTH / 2 - 170, tableY + 8 * 30 + 34, 340, 64, '↻  RACE AGAIN');
    ctx.textAlign = 'left';
  }

  // Screen-space confetti over the podium: seeded pieces drifting down,
  // so the finish celebration reads even in a still frame.
  function drawResultsConfetti(state) {
    const colors = ['#ff7a29', '#ffe14d', '#37c8e8', '#69d95f', '#ff6a7a', '#ffffff'];
    for (let i = 0; i < 110; i++) {
      const x = ((i * 613) % VIEW_WIDTH) + Math.sin(state.wallTime * 2 + i) * 14;
      const y = ((i * 271 + state.wallTime * 90) % (VIEW_HEIGHT + 40)) - 20;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(i * 1.7 + state.wallTime * 3);
      ctx.fillStyle = colors[i % colors.length];
      ctx.globalAlpha = 0.9;
      ctx.fillRect(-6, -3, 12, 6);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function drawCenterBanner(state) {
    const { text, subtext, age } = state.banner;
    const scale = age < 0.18 ? 0.7 + (age / 0.18) * 0.3 : 1;
    ctx.save();
    ctx.translate(VIEW_WIDTH / 2, 210);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.font = `900 64px ${FONT}`;
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(20,10,4,0.88)';
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = '#ffe14d';
    ctx.fillText(text, 0, 0);
    if (subtext) {
      ctx.font = `800 26px ${FONT}`;
      ctx.lineWidth = 7;
      ctx.strokeText(subtext, 0, 44);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(subtext, 0, 44);
    }
    ctx.restore();
    ctx.textAlign = 'left';
  }

  function drawToast(state) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, state.toast.life);
    hudPanel(VIEW_WIDTH / 2 - 260, 18, 520, 48);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 22px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(state.toast.text, VIEW_WIDTH / 2, 50);
    ctx.restore();
    ctx.textAlign = 'left';
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  return { draw, camera };
}

export function formatRaceTime(seconds) {
  if (!isFinite(seconds)) return '--:--.-';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`;
}

export function ordinalSuffix(place) {
  return ['st', 'nd', 'rd'][place - 1] || 'th';
}
