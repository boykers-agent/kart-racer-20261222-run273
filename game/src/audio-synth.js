// audio-synth.js — every sound is synthesized live with WebAudio: the
// player's engine hum, countdown beeps, pickup chimes, boost whooshes,
// hit thuds, lap and finish jingles, and a lazy sunset bass-and-pluck
// music loop. No audio files, nothing loaded over the network.

let ctx = null;
let masterGain = null;
let engineOsc = null;
let engineGain = null;
let musicTimer = null;
let musicStep = 0;
let muted = false;

export function initAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return true;
  }
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return false;
  ctx = new AudioCtor();
  masterGain = ctx.createGain();
  masterGain.gain.value = muted ? 0 : 0.55;
  masterGain.connect(ctx.destination);

  // The engine: a sawtooth through a lowpass, pitch following speed.
  engineOsc = ctx.createOscillator();
  engineOsc.type = 'sawtooth';
  const engineFilter = ctx.createBiquadFilter();
  engineFilter.type = 'lowpass';
  engineFilter.frequency.value = 620;
  engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  engineOsc.connect(engineFilter).connect(engineGain).connect(masterGain);
  engineOsc.start();
  startMusicLoop();
  return true;
}

export function setMuted(value) {
  muted = value;
  if (masterGain) masterGain.gain.value = muted ? 0 : 0.55;
  return muted;
}

export function updateEngine(speedRatio, boosting, racing) {
  if (!ctx || !engineOsc) return;
  const targetFreq = 62 + speedRatio * 165 + (boosting ? 38 : 0);
  engineOsc.frequency.setTargetAtTime(targetFreq, ctx.currentTime, 0.06);
  engineGain.gain.setTargetAtTime(racing ? 0.055 + speedRatio * 0.05 : 0, ctx.currentTime, 0.1);
}

function tone(freq, duration, { type = 'sine', gain = 0.16, delay = 0, slideTo = null } = {}) {
  if (!ctx) return;
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + duration);
  amp.gain.setValueAtTime(gain, start);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(amp).connect(masterGain);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function noiseBurst(duration, { gain = 0.2, delay = 0, filterFreq = 900 } = {}) {
  if (!ctx) return;
  const start = ctx.currentTime + delay;
  const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = filterFreq;
  const amp = ctx.createGain();
  amp.gain.value = gain;
  source.connect(filter).connect(amp).connect(masterGain);
  source.start(start);
}

export const sfx = {
  countdownBeep(final) {
    tone(final ? 880 : 440, final ? 0.5 : 0.22, { type: 'square', gain: 0.12 });
  },
  pickup() {
    tone(660, 0.12, { type: 'triangle', gain: 0.16 });
    tone(990, 0.18, { type: 'triangle', gain: 0.16, delay: 0.07 });
  },
  itemReady() {
    tone(1175, 0.14, { type: 'triangle', gain: 0.15 });
    tone(1568, 0.22, { type: 'triangle', gain: 0.13, delay: 0.08 });
  },
  boost() {
    noiseBurst(0.55, { gain: 0.22, filterFreq: 1400 });
    tone(220, 0.5, { type: 'sawtooth', gain: 0.05, slideTo: 660 });
  },
  driftTier(tier) {
    tone(tier >= 2 ? 1320 : 880, 0.1, { type: 'square', gain: 0.05 });
  },
  hit() {
    noiseBurst(0.3, { gain: 0.3, filterFreq: 300 });
    tone(160, 0.35, { type: 'sine', gain: 0.24, slideTo: 60 });
  },
  shieldBlock() {
    tone(520, 0.2, { type: 'sine', gain: 0.18, slideTo: 1040 });
  },
  seekerLaunch() {
    tone(440, 0.4, { type: 'sawtooth', gain: 0.07, slideTo: 1760 });
  },
  lapJingle(finalLap) {
    const notes = finalLap ? [784, 988, 1175, 1568] : [659, 784, 988];
    notes.forEach((freq, i) => tone(freq, 0.24, { type: 'triangle', gain: 0.16, delay: i * 0.11 }));
  },
  finishFanfare(won) {
    const notes = won ? [523, 659, 784, 1047, 784, 1047] : [392, 523, 659, 784];
    notes.forEach((freq, i) => tone(freq, 0.42, { type: 'triangle', gain: 0.18, delay: i * 0.16 }));
    noiseBurst(0.8, { gain: 0.06, filterFreq: 3200, delay: 0.2 });
  },
  uiClick() {
    tone(740, 0.08, { type: 'triangle', gain: 0.12 });
  },
};

// A two-bar sunset loop: warm bass roots under a pentatonic pluck line,
// scheduled a step at a time so it never blocks the race loop.
const BASS_LINE = [110, 0, 110, 0, 87.3, 0, 87.3, 0, 98, 0, 98, 0, 130.8, 0, 146.8, 0];
const PLUCK_LINE = [440, 0, 523.3, 659.3, 0, 587.3, 523.3, 0, 440, 0, 392, 440, 523.3, 0, 659.3, 0];

function startMusicLoop() {
  if (musicTimer) return;
  musicTimer = setInterval(() => {
    if (!ctx || muted) return;
    const step = musicStep % 16;
    if (BASS_LINE[step]) tone(BASS_LINE[step], 0.34, { type: 'triangle', gain: 0.11 });
    if (PLUCK_LINE[step]) tone(PLUCK_LINE[step], 0.22, { type: 'sine', gain: 0.045 });
    musicStep++;
  }, 268); // eighth notes at roughly 112 bpm
}
