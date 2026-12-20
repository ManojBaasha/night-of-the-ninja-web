import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const webRoot = join(__dirname, '..');
const outDir = join(webRoot, 'public', 'art');
const rawRoot =
  process.env.NOTN_ART_DIR || '/tmp/notn-art-raw/night-of-the-ninja-art';

// Clean existing art dir so old placeholders don't linger
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const CARD_WIDTHS = [320, 640, 960];
const STANDEE_WIDTHS = [320, 640, 960];

/**
 * Removes any small isolated opaque island (the bottom-right sparkle mark)
 * inside the bottom-right quadrant of an RGBA image without touching the main
 * silhouette or any elements elsewhere in the frame.
 */
async function cleanTransparentCornerSparkle(inputPath) {
  const { data, info } = await sharp(inputPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const buf = Buffer.from(data);

  // Connected-component labeling on opaque pixels (alpha > 12) using a downsampled 4x grid for speed
  const scale = 4;
  const gw = Math.ceil(width / scale);
  const gh = Math.ceil(height / scale);
  const opaque = new Uint8Array(gw * gh);

  for (let y = 0; y < height; y++) {
    const gy = (y / scale) | 0;
    for (let x = 0; x < width; x++) {
      const a = buf[(y * width + x) * 4 + 3];
      if (a > 12) {
        opaque[gy * gw + ((x / scale) | 0)] = 1;
      }
    }
  }

  const labels = new Int32Array(gw * gh);
  const sizes = [0];
  let nextLabel = 1;
  const stack = [];

  for (let i = 0; i < opaque.length; i++) {
    if (!opaque[i] || labels[i]) continue;
    const label = nextLabel++;
    let size = 0;
    stack.push(i);
    labels[i] = label;
    while (stack.length > 0) {
      const cur = stack.pop();
      size++;
      const cx = cur % gw;
      const cy = (cur / gw) | 0;
      const neighbors = [
        cx > 0 ? cur - 1 : -1,
        cx + 1 < gw ? cur + 1 : -1,
        cy > 0 ? cur - gw : -1,
        cy + 1 < gh ? cur + gw : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && opaque[n] && !labels[n]) {
          labels[n] = label;
          stack.push(n);
        }
      }
    }
    sizes.push(size);
  }

  // Find largest component (the ninja or shuriken)
  let maxSize = 0;
  for (let l = 1; l < sizes.length; l++) {
    if (sizes[l] > maxSize) maxSize = sizes[l];
  }

  // Zero alpha for any small disconnected island (< 5% of main body) inside the bottom-right corner
  const minX = Math.floor(width * 0.72);
  const minY = Math.floor(height * 0.72);
  for (let y = minY; y < height; y++) {
    const gy = (y / scale) | 0;
    for (let x = minX; x < width; x++) {
      const gx = (x / scale) | 0;
      const lbl = labels[gy * gw + gx];
      if (lbl > 0 && sizes[lbl] < maxSize * 0.05) {
        const idx = (y * width + x) * 4;
        buf[idx + 3] = 0;
      }
    }
  }

  return sharp(buf, { raw: { width, height, channels: 4 } });
}

/**
 * Crops the torn washi paper strip out of paper_strip.png (removing top/bottom dark bars
 * and the bottom-right sparkle) and keys out the uniform dark charcoal exterior to alpha.
 */
async function processPaperStrip(inputPath) {
  const meta = await sharp(inputPath).metadata();
  const cropTop = Math.round(meta.height * 0.23);
  const cropHeight = Math.round(meta.height * 0.52);

  const { data, info } = await sharp(inputPath)
    .extract({ left: 0, top: cropTop, width: meta.width, height: cropHeight })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const buf = Buffer.from(data);

  // Flood-fill dark charcoal exterior from top and bottom rows to transparent
  const visited = new Uint8Array(width * height);
  const queue = [];
  const isDarkBg = (idx4) => {
    const r = buf[idx4];
    const g = buf[idx4 + 1];
    const b = buf[idx4 + 2];
    const lum = (r + g + b) / 3;
    return lum < 85 && Math.max(r, g, b) - Math.min(r, g, b) < 28;
  };

  for (let x = 0; x < width; x++) {
    const topPos = x;
    if (isDarkBg(topPos * 4)) {
      visited[topPos] = 1;
      queue.push(topPos);
    }
    const botPos = (height - 1) * width + x;
    if (isDarkBg(botPos * 4)) {
      visited[botPos] = 1;
      queue.push(botPos);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const pos = queue[head++];
    buf[pos * 4 + 3] = 0;
    const x = pos % width;
    const y = (pos / width) | 0;
    const neighbors = [
      x > 0 ? pos - 1 : -1,
      x + 1 < width ? pos + 1 : -1,
      y > 0 ? pos - width : -1,
      y + 1 < height ? pos + width : -1,
    ];
    for (const n of neighbors) {
      if (n >= 0 && !visited[n] && isDarkBg(n * 4)) {
        visited[n] = 1;
        queue.push(n);
      }
    }
  }

  const base = sharp(buf, { raw: { width, height, channels: 4 } }).trim();
  for (const w of [640, 1280]) {
    await base
      .clone()
      .resize({ width: w })
      .webp({ quality: 84, alphaQuality: 90 })
      .toFile(join(outDir, `ui-paper-strip-${w}.webp`));
  }
}

async function processCardFront(inputPath, outBaseName) {
  for (const w of CARD_WIDTHS) {
    const h = Math.round((w * 7) / 5);
    await sharp(inputPath)
      .resize(w, h, { fit: 'cover', position: 'centre' })
      .webp({ quality: 82 })
      .toFile(join(outDir, `${outBaseName}-${w}.webp`));
  }
}

async function processCardBack(inputPath, outBaseName) {
  const meta = await sharp(inputPath).metadata();
  // Symmetric horizontal crop + bottom crop removes the bottom-right sparkle while keeping artwork centered
  const cropW = Math.round(meta.width * 0.8);
  const cropH = Math.round(meta.height * 0.82);
  const left = Math.round((meta.width - cropW) / 2);
  const top = Math.round(meta.height * 0.04);

  for (const w of CARD_WIDTHS) {
    const h = Math.round((w * 7) / 5);
    await sharp(inputPath)
      .extract({ left, top, width: cropW, height: cropH })
      .resize(w, h, { fit: 'cover', position: 'centre' })
      .webp({ quality: 82 })
      .toFile(join(outDir, `${outBaseName}-${w}.webp`));
  }
}

async function processCroppedTopLeft(inputPath, outBaseName, widths, keepFraction = 0.84) {
  const meta = await sharp(inputPath).metadata();
  const cropW = Math.round(meta.width * keepFraction);
  const cropH = Math.round(meta.height * keepFraction);

  for (const w of widths) {
    await sharp(inputPath)
      .extract({ left: 0, top: 0, width: cropW, height: cropH })
      .resize({ width: w })
      .webp({ quality: 82 })
      .toFile(join(outDir, `${outBaseName}-${w}.webp`));
  }
}

let count = 0;

// 1. Ninja Card Fronts (13 unique cards) + Card Back
const CARD_MAP = [
  ['cards/card_spy.png', 'card-spy'],
  ['cards/card_mystic.png', 'card-mystic'],
  ['cards/card_trickster_shapeshifter.png', 'card-shapeshifter'],
  ['cards/card_trickster_grave_digger.png', 'card-grave_digger'],
  ['cards/card_trickster_troublemaker.png', 'card-troublemaker'],
  ['cards/card_trickster_spirit_merchant.png', 'card-spirit_merchant'],
  ['cards/card_trickster_thief.png', 'card-thief'],
  ['cards/card_trickster_judge.png', 'card-judge'],
  ['cards/card_blind_assassin.png', 'card-blind_assassin'],
  ['cards/card_shinobi.png', 'card-shinobi'],
  ['cards/card_mirror_monk.png', 'card-mirror_monk'],
  ['cards/card_martyr.png', 'card-martyr'],
  ['cards/card_mastermind.png', 'card-mastermind'],
];

for (const [rel, outBase] of CARD_MAP) {
  await processCardFront(join(rawRoot, rel), outBase);
  count += CARD_WIDTHS.length;
}
await processCardBack(join(rawRoot, 'cards/card_back_ninja.png'), 'card-back-ninja');
count += CARD_WIDTHS.length;

// 2. Houses (3 fronts + 1 back)
for (const [rel, outBase] of [
  ['houses/house_lotus.png', 'house-lotus'],
  ['houses/house_crane.png', 'house-crane'],
  ['houses/house_ronin.png', 'house-ronin'],
]) {
  await processCardFront(join(rawRoot, rel), outBase);
  count += CARD_WIDTHS.length;
}
await processCardBack(join(rawRoot, 'houses/house_back.png'), 'house-back');
count += CARD_WIDTHS.length;

// 3. Standees (11 transparent seats) at 320w / 640w / 960w
const standeeFiles = readdirSync(join(rawRoot, 'standees'))
  .filter((f) => f.endsWith('.png'))
  .sort();

for (let i = 0; i < standeeFiles.length; i++) {
  const file = standeeFiles[i];
  const cleaned = await cleanTransparentCornerSparkle(join(rawRoot, 'standees', file));
  const trimmed = cleaned.trim();
  const seatNum = String(i + 1).padStart(2, '0');
  for (const w of STANDEE_WIDTHS) {
    await trimmed
      .clone()
      .resize({ width: w, height: w, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 84, alphaQuality: 90 })
      .toFile(join(outDir, `standee-${seatNum}-${w}.webp`));
    count++;
  }
}

// 4. Backgrounds (Night & Dawn, Portrait & Landscape)
await processCroppedTopLeft(
  join(rawRoot, 'backgrounds/bg_night_phone.png'),
  'bg-night-portrait',
  [640, 1080],
  0.84,
);
await processCroppedTopLeft(
  join(rawRoot, 'backgrounds/bg_night_laptop.png'),
  'bg-night-landscape',
  [960, 1920],
  0.84,
);
await processCroppedTopLeft(
  join(rawRoot, 'backgrounds/bg_dawn_phone.png'),
  'bg-dawn-portrait',
  [640, 1080],
  0.84,
);
await processCroppedTopLeft(
  join(rawRoot, 'backgrounds/bg_dawn_laptop.png'),
  'bg-dawn-landscape',
  [960, 1920],
  0.84,
);
count += 8;

// 5. Booklet assets (cover, parchment paper, 4 chapter headers)
await processCroppedTopLeft(
  join(rawRoot, 'booklet/booklet_cover.png'),
  'booklet-cover',
  [640, 960],
  0.82,
);
await processCroppedTopLeft(
  join(rawRoot, 'booklet/booklet_paper.png'),
  'booklet-paper',
  [640],
  0.78,
);
for (const [rel, outBase] of [
  ['booklet/header_how_to_play.png', 'booklet-header-how-to-play'],
  ['booklet/header_round.png', 'booklet-header-round'],
  ['booklet/header_houses.png', 'booklet-header-houses'],
  ['booklet/header_questions.png', 'booklet-header-questions'],
]) {
  await processCroppedTopLeft(join(rawRoot, rel), outBase, [640, 1280], 0.84);
  count += 2;
}
count += 3;

// 6. UI assets (transparent shuriken token + torn paper strip)
const cleanedToken = await cleanTransparentCornerSparkle(
  join(rawRoot, 'ui/token_shuriken.png'),
);
const trimmedToken = cleanedToken.trim();
for (const w of [128, 320]) {
  await trimmedToken
    .clone()
    .resize({ width: w, height: w, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 86, alphaQuality: 92 })
    .toFile(join(outDir, `ui-token-shuriken-${w}.webp`));
  count++;
}

await processPaperStrip(join(rawRoot, 'ui/paper_strip.png'));
count += 2;

console.log(`Processed ${count} optimized WebP art assets into ${outDir}`);
