import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = join(process.cwd(), 'e2e', 'screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });

const VIEWPORTS = [
  { width: 375, height: 812, isMobile: true },
  { width: 768, height: 1024, isMobile: false },
  { width: 1280, height: 800, isMobile: false },
  { width: 1920, height: 1080, isMobile: false },
] as const;

const SCREENS = [
  { id: 'home', url: '/', hasTable: false },
  { id: 'lobby', url: '/?demo=lobby', hasTable: false },
  { id: 'house-view', url: '/?demo=house-view', hasTable: true },
  { id: 'draft', url: '/?demo=draft', hasTable: true },
  { id: 'night-declare', url: '/?demo=night-declare', hasTable: true },
  { id: 'night-waiting', url: '/?demo=night-waiting', hasTable: true },
  { id: 'night-react', url: '/?demo=night-react', hasTable: true },
  { id: 'house-reveal', url: '/?demo=house-reveal', hasTable: true },
  { id: 'game-over', url: '/?demo=game-over', hasTable: true },
  { id: 'guidebook', url: '/?demo=guidebook', hasTable: true },
  { id: 'card-explain', url: '/?demo=card-explain', hasTable: true },
] as const;

for (const vp of VIEWPORTS) {
  test.describe(`Viewport ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    for (const screen of SCREENS) {
      test(`renders ${screen.id} cleanly and captures screenshot`, async ({ page }) => {
        await page.goto(screen.url, { waitUntil: 'networkidle' });

        // Verify no horizontal page overflow
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow).toBeLessThanOrEqual(2);

        // Verify responsive <picture> background with portrait & landscape WebP sources
        const sources = page.locator('picture source[type="image/webp"]');
        await expect(sources).toHaveCount(2);

        if (screen.hasTable) {
          if (vp.isMobile) {
            await expect(page.getByTestId('phone-seat-grid')).toBeVisible();
            await expect(page.getByTestId('desktop-seat-ring')).toBeHidden();
          } else {
            await expect(page.getByTestId('desktop-seat-ring')).toBeVisible();
            await expect(page.getByTestId('phone-seat-grid')).toBeHidden();
          }
          await expect(page.getByTestId('bottom-hand-tray')).toBeVisible();
        }

        // Verify 5:7 aspect ratio & WebP srcset on visible cards (e.g. draft / night-declare / night-react)
        if (screen.id === 'draft' || screen.id === 'night-declare' || screen.id === 'night-react') {
          const firstCardImg = page.locator('img[srcset*="320w"]').first();
          await expect(firstCardImg).toBeVisible();
          const srcset = await firstCardImg.getAttribute('srcset');
          expect(srcset).toContain('320w');
          expect(srcset).toContain('640w');
          expect(srcset).toContain('960w');

          const box = await firstCardImg.boundingBox();
          expect(box).not.toBeNull();
          const ratio = box!.width / box!.height;
          expect(Math.abs(ratio - 5 / 7)).toBeLessThan(0.08);
        }

        await page.screenshot({
          path: join(SCREENSHOT_DIR, `${screen.id}-${vp.width}w.png`),
          fullPage: false,
        });
      });
    }
  });
}
