import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, '..', 'public', 'audio');
mkdirSync(outDir, { recursive: true });

const SAMPLE_RATE = 22050;

function writeWav(filename, samples) {
  const numSamples = samples.length;
  const buffer = Buffer.alloc(44 + numSamples * 2);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + numSamples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28); // Byte rate
  buffer.writeUInt16LE(2, 32); // Block align
  buffer.writeUInt16LE(16, 34); // Bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(numSamples * 2, 40);

  let peak = 0;
  for (let i = 0; i < numSamples; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  const scale = peak > 0.92 ? 0.92 / peak : 1;

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] * scale));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }

  writeFileSync(join(outDir, filename), buffer);
}

// Deterministic noise generator for reproducible builds
function makeRng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

function makeBuf(durationSec) {
  return new Float64Array(Math.floor(SAMPLE_RATE * durationSec));
}

// Simple 1-pole lowpass helper
function lowpass(arr, alpha) {
  let prev = 0;
  for (let i = 0; i < arr.length; i++) {
    prev += alpha * (arr[i] - prev);
    arr[i] = prev;
  }
}

// 1. card-deal.wav: crisp cut-paper slide
{
  const buf = makeBuf(0.14);
  const rand = makeRng(11);
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.sin(Math.min(1, t / 0.025) * (Math.PI / 2)) * Math.exp(-t * 28);
    buf[i] = rand() * env * 0.6;
  }
  lowpass(buf, 0.35);
  writeWav('card-deal.wav', buf);
}

// 2. card-play.wav: crisp card snap + soft wood table tap
{
  const buf = makeBuf(0.18);
  const rand = makeRng(22);
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const snap = rand() * Math.exp(-t * 55) * 0.55;
    const wood = Math.sin(2 * Math.PI * (240 - t * 600) * t) * Math.exp(-t * 36) * 0.5;
    buf[i] = snap + wood;
  }
  lowpass(buf, 0.45);
  writeWav('card-play.wav', buf);
}

// 3. house-flip.wav: soft paper turn + subtle shimmer
{
  const buf = makeBuf(0.26);
  const rand = makeRng(33);
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const paper = rand() * Math.sin(Math.min(1, t / 0.06) * Math.PI) * Math.exp(-t * 14) * 0.45;
    const tone = Math.sin(2 * Math.PI * 392 * t) * Math.exp(-t * 12) * 0.18;
    buf[i] = paper + tone;
  }
  lowpass(buf, 0.32);
  writeWav('house-flip.wav', buf);
}

// 4. phase-drum.wav: deep resonant taiko drum
{
  const buf = makeBuf(0.48);
  const rand = makeRng(44);
  let phase = 0;
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const freq = 58 + 64 * Math.exp(-t * 22);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const body = Math.sin(phase) * Math.exp(-t * 6.5) * 0.78;
    const overtone = Math.sin(phase * 1.58) * Math.exp(-t * 14) * 0.25;
    const impact = rand() * Math.exp(-t * 85) * 0.35;
    buf[i] = body + overtone + impact;
  }
  writeWav('phase-drum.wav', buf);
}

// 5. kill-slash.wav: swift katana whoosh + subtle metallic shimmer
{
  const buf = makeBuf(0.36);
  const rand = makeRng(55);
  let prev = 0;
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const n = rand();
    // High-pass shimmer
    const hp = n - prev * 0.85;
    prev = n;
    const env = Math.pow(Math.sin(Math.min(1, t / 0.14) * Math.PI), 0.7) * Math.exp(-t * 9);
    const ring =
      (Math.sin(2 * Math.PI * 1760 * t) * 0.12 +
        Math.sin(2 * Math.PI * 2637 * t) * 0.07) *
      Math.exp(-t * 14);
    buf[i] = hp * env * 0.45 + ring;
  }
  writeWav('kill-slash.wav', buf);
}

// 6. standee-fall.wav: double wooden clack (tip + bounce on tabletop)
{
  const buf = makeBuf(0.28);
  const rand = makeRng(66);
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const hit1 =
      (Math.sin(2 * Math.PI * 310 * t) * 0.55 + rand() * 0.35) * Math.exp(-t * 48);
    const t2 = Math.max(0, t - 0.095);
    const hit2 =
      t >= 0.095
        ? (Math.sin(2 * Math.PI * 370 * t2) * 0.35 + rand() * 0.2) * Math.exp(-t2 * 60)
        : 0;
    buf[i] = hit1 + hit2;
  }
  lowpass(buf, 0.5);
  writeWav('standee-fall.wav', buf);
}

// 7. react-bell.wav: resonant temple bell chime (Mirror Monk / Reaction)
{
  const buf = makeBuf(0.6);
  const partials = [
    [587.33, 0.42, 4.5],
    [1174.66, 0.24, 6.2],
    [1567.98, 0.16, 8.0],
    [2349.32, 0.1, 11.5],
  ];
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const attack = Math.min(1, t / 0.008);
    let val = 0;
    for (const [freq, amp, decay] of partials) {
      val += Math.sin(2 * Math.PI * freq * t) * amp * Math.exp(-t * decay);
    }
    buf[i] = val * attack;
  }
  writeWav('react-bell.wav', buf);
}

// 8. honor-chime.wav: warm pentatonic two-note pluck (D5 -> A5)
{
  const buf = makeBuf(0.45);
  const notes = [
    { start: 0, freq: 587.33 },
    { start: 0.09, freq: 880.0 },
  ];
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    let val = 0;
    for (const n of notes) {
      if (t >= n.start) {
        const dt = t - n.start;
        const atk = Math.min(1, dt / 0.006);
        val +=
          (Math.sin(2 * Math.PI * n.freq * dt) * 0.45 +
            Math.sin(2 * Math.PI * n.freq * 2 * dt) * 0.16) *
          Math.exp(-dt * 9) *
          atk;
      }
    }
    buf[i] = val;
  }
  writeWav('honor-chime.wav', buf);
}

// 9. reveal-gong.wav: dawn reveal resonant gong swell
{
  const buf = makeBuf(0.85);
  const partials = [
    [146.83, 0.45, 2.8],
    [220.0, 0.26, 3.6],
    [293.66, 0.22, 4.2],
    [440.0, 0.14, 5.4],
    [659.25, 0.09, 6.8],
  ];
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const atk = Math.min(1, t / 0.035);
    let val = 0;
    for (const [f, a, d] of partials) {
      val += Math.sin(2 * Math.PI * f * t) * a * Math.exp(-t * d);
    }
    buf[i] = val * atk;
  }
  writeWav('reveal-gong.wav', buf);
}

// 10. victory.wav: triumphant Japanese Yo-scale pentatonic chime (D5 E5 G5 A5 D6)
{
  const buf = makeBuf(0.95);
  const notes = [
    { start: 0.0, freq: 587.33 },
    { start: 0.11, freq: 659.25 },
    { start: 0.22, freq: 783.99 },
    { start: 0.33, freq: 880.0 },
    { start: 0.46, freq: 1174.66 },
  ];
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    let val = 0;
    for (const n of notes) {
      if (t >= n.start) {
        const dt = t - n.start;
        const atk = Math.min(1, dt / 0.008);
        val +=
          (Math.sin(2 * Math.PI * n.freq * dt) * 0.38 +
            Math.sin(2 * Math.PI * n.freq * 2 * dt) * 0.12) *
          Math.exp(-dt * 5.2) *
          atk;
      }
    }
    buf[i] = val;
  }
  writeWav('victory.wav', buf);
}

console.log(`Generated 10 CC0 sound effects in ${outDir}`);
