import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, '..', 'public', 'art');
mkdirSync(outDir, { recursive: true });

const CARD_THEMES = [
  { name: 'card-spy', c1: '#3b2406', c2: '#1a1105', accent: '#f59e0b' },
  { name: 'card-mystic', c1: '#0a2f3a', c2: '#071820', accent: '#22d3ee' },
  { name: 'card-trickster', c1: '#420d1b', c2: '#1a060b', accent: '#f43f5e' },
  { name: 'card-blind_assassin', c1: '#2d1247', c2: '#13081f', accent: '#a855f7' },
  { name: 'card-shinobi', c1: '#151c48', c2: '#080b1f', accent: '#6366f1' },
  { name: 'card-reaction', c1: '#0b3528', c2: '#061a14', accent: '#10b981' },
  { name: 'card-reveal', c1: '#3d2c0a', c2: '#1b1305', accent: '#eab308' },
  { name: 'card-house-lotus', c1: '#10315c', c2: '#08182e', accent: '#38bdf8' },
  { name: 'card-house-crane', c1: '#5c141c', c2: '#29090d', accent: '#fb7185' },
  { name: 'card-house-ronin', c1: '#3b1c54', c2: '#190c26', accent: '#c084fc' },
  { name: 'card-back', c1: '#1f2330', c2: '#0d0f16', accent: '#94a3b8' },
];

const CARD_WIDTHS = [320, 640, 960];

const BACKGROUNDS = [
  { name: 'bg-table-portrait-640', w: 640, h: 1138 },
  { name: 'bg-table-portrait-1080', w: 1080, h: 1920 },
  { name: 'bg-table-landscape-960', w: 960, h: 540 },
  { name: 'bg-table-landscape-1920', w: 1920, h: 1080 },
];

const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  '/home/healer/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome';

const browser = await chromium.launch({
  executablePath,
  args: ['--disable-crash-reporter', '--no-sandbox'],
  env: {
    ...process.env,
    XDG_CONFIG_HOME: '/tmp/chromium-config',
    XDG_CACHE_HOME: '/tmp/chromium-cache',
  },
});
const page = await browser.newPage();

async function renderWebp(spec) {
  const dataUrl = await page.evaluate(({ w, h, c1, c2, accent, isBg }) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createRadialGradient(w * 0.5, h * 0.35, w * 0.05, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
    grad.addColorStop(0, c1);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle geometric Japanese shoji/seigaiha accent lines (no baked text!)
    ctx.strokeStyle = accent;
    ctx.globalAlpha = isBg ? 0.08 : 0.18;
    ctx.lineWidth = Math.max(1, w / 200);

    if (isBg) {
      const step = Math.round(Math.min(w, h) / 10);
      for (let x = 0; x <= w; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y <= h; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.14;
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.45, Math.min(w, h) * 0.32, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // Ornamental card crest ring + inner frame
      const pad = Math.round(w * 0.07);
      ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.42, w * 0.24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.1;
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.42, w * 0.34, 0, Math.PI * 2);
      ctx.stroke();
    }

    return canvas.toDataURL('image/webp', 0.82);
  }, spec);

  const base64 = dataUrl.replace(/^data:image\/webp;base64,/, '');
  return Buffer.from(base64, 'base64');
}

for (const theme of CARD_THEMES) {
  for (const w of CARD_WIDTHS) {
    const h = Math.round((w * 7) / 5);
    const buf = await renderWebp({ w, h, c1: theme.c1, c2: theme.c2, accent: theme.accent, isBg: false });
    writeFileSync(join(outDir, `${theme.name}-${w}.webp`), buf);
  }
}

for (const bg of BACKGROUNDS) {
  const buf = await renderWebp({ w: bg.w, h: bg.h, c1: '#171b28', c2: '#090b10', accent: '#d9a441', isBg: true });
  writeFileSync(join(outDir, `${bg.name}.webp`), buf);
}

await browser.close();
console.log(`Generated ${CARD_THEMES.length * CARD_WIDTHS.length + BACKGROUNDS.length} WebP placeholder assets in ${outDir}`);
