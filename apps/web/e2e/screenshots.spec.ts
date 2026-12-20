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
  { id: 'home', url: '/', hasTable: false, hasTimer: false, yourTurn: false },
  { id: 'lobby', url: '/?demo=lobby', hasTable: false, hasTimer: false, yourTurn: false },
  { id: 'house-view', url: '/?demo=house-view', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'draft', url: '/?demo=draft', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'table-4p', url: '/?demo=table-4p', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'table-11p', url: '/?demo=table-11p', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'night-declare', url: '/?demo=night-declare', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'night-waiting', url: '/?demo=night-waiting', hasTable: true, hasTimer: true, yourTurn: false },
  { id: 'night-react', url: '/?demo=night-react', hasTable: true, hasTimer: true, yourTurn: true },
  { id: 'house-reveal', url: '/?demo=house-reveal', hasTable: true, hasTimer: true, yourTurn: false },
  { id: 'game-over', url: '/?demo=game-over', hasTable: true, hasTimer: false, yourTurn: false },
  { id: 'guidebook', url: '/?demo=guidebook', hasTable: true, hasTimer: true, yourTurn: false },
  { id: 'guidebook-cards', url: '/?demo=guidebook-cards', hasTable: true, hasTimer: true, yourTurn: false },
  { id: 'card-explain', url: '/?demo=card-explain', hasTable: true, hasTimer: true, yourTurn: false },
  { id: 'tutorial', url: '/?demo=tutorial', hasTable: true, hasTimer: true, yourTurn: false },
  { id: 'auth', url: '/?demo=auth', hasTable: false, hasTimer: false, yourTurn: false },
  { id: 'profile', url: '/?demo=profile', hasTable: false, hasTimer: false, yourTurn: false },
  { id: 'leaderboard', url: '/?demo=leaderboard', hasTable: false, hasTimer: false, yourTurn: false },
] as const;

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  tolerancePx = 2,
): boolean {
  return (
    a.x + a.width - tolerancePx > b.x &&
    b.x + b.width - tolerancePx > a.x &&
    a.y + a.height - tolerancePx > b.y &&
    b.y + b.height - tolerancePx > a.y
  );
}

for (const vp of VIEWPORTS) {
  test.describe(`Viewport ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    for (const screen of SCREENS) {
      test(`renders ${screen.id} cleanly and captures screenshot`, async ({ page }) => {
        await page.goto(screen.url, { waitUntil: 'networkidle' });
        // Allow initial Motion transitions (uniform 280ms) to settle cleanly
        await page.waitForTimeout(380);

        // Verify no horizontal page overflow
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow).toBeLessThanOrEqual(2);

        // Verify responsive <picture> background with portrait & landscape WebP sources
        const sources = page.locator('picture source[type="image/webp"]');
        await expect(sources).toHaveCount(2);

        // Verify every visible <img> loaded cleanly with non-zero natural dimensions
        await expect
          .poll(
            async () =>
              page.evaluate(() => {
                const imgs = Array.from(document.querySelectorAll('img'));
                return imgs
                  .filter((img) => {
                    const style = window.getComputedStyle(img);
                    const rect = img.getBoundingClientRect();
                    return (
                      style.display !== 'none' &&
                      style.visibility !== 'hidden' &&
                      rect.width > 0 &&
                      rect.height > 0
                    );
                  })
                  .filter((img) => !img.complete || img.naturalWidth === 0)
                  .map((img) => img.currentSrc || img.src);
              }),
            { timeout: 6_000 },
          )
          .toEqual([]);

        if (screen.id === 'lobby') {
          await expect(page.getByTestId('room-settings-panel')).toBeVisible();
          await expect(page.getByTestId('setting-winning-honor')).toHaveText('10');
          // Verify zero default browser number inputs remain
          await expect(page.locator('input[type="number"]')).toHaveCount(0);
          await expect(
            page.getByRole('button', { name: 'Increase House View seconds' }),
          ).toBeVisible();
        }

        if (screen.id === 'auth') {
          await expect(page.getByTestId('auth-modal')).toBeVisible();
        }
        if (screen.id === 'profile') {
          await expect(page.getByTestId('profile-modal')).toBeVisible();
          await expect(page.getByText('House Allegiance')).toBeVisible();
        }
        if (screen.id === 'leaderboard') {
          await expect(page.getByTestId('leaderboard-modal')).toBeVisible();
          await expect(page.getByText('Win Rate (5+ Games)')).toBeVisible();
        }

        if (screen.hasTable) {
          if (vp.isMobile) {
            await expect(page.getByTestId('phone-seat-grid')).toBeVisible();
            await expect(page.getByTestId('desktop-seat-ring')).toBeHidden();
            await expect(page.getByTestId('mobile-latest-event')).toBeVisible();
            await expect(page.getByTestId('desktop-recent-events')).toBeHidden();
          } else {
            await expect(page.getByTestId('desktop-seat-ring')).toBeVisible();
            await expect(page.getByTestId('phone-seat-grid')).toBeHidden();
            await expect(page.getByTestId('desktop-recent-events')).toBeVisible();
            await expect(page.getByTestId('mobile-latest-event')).toBeHidden();
          }
          await expect(page.getByTestId('bottom-hand-tray')).toBeVisible();
        }

        if (screen.id === 'house-view' || screen.id === 'draft' || screen.id === 'table-4p') {
          await expect(page.getByTestId('waiting-on-names')).toBeVisible();
        }
        if (screen.id === 'night-declare' || screen.id === 'night-react' || screen.id === 'table-11p') {
          await expect(page.getByTestId('waiting-on-names')).toHaveCount(0);
        }

        if (screen.id === 'game-over') {
          await expect(page.getByText('R4 · Match Complete')).toBeVisible();
          await expect(page.getByText('R0 · Match Complete')).toHaveCount(0);
        }

        if (screen.hasTimer && !['guidebook', 'guidebook-cards', 'card-explain', 'tutorial'].includes(screen.id)) {
          await expect(page.getByTestId('countdown-ring')).toBeVisible();
        }

        if (screen.yourTurn) {
          await expect(page.getByTestId('your-turn-badge')).toBeVisible();
        }

        if (screen.id === 'night-react' || screen.id === 'house-reveal') {
          const seatContainer = vp.isMobile
            ? page.getByTestId('phone-seat-grid')
            : page.getByTestId('desktop-seat-ring');
          await expect(seatContainer.getByTestId('standee-alive').first()).toBeVisible();
          await expect(seatContainer.getByTestId('standee-dead').first()).toBeVisible();
        }

        // Verify 4, 7, and 11 player desktop seats stay inside seat-table-container (never overlapping recent events column or centre panel)
        if (
          !vp.isMobile &&
          (screen.id === 'table-4p' || screen.id === 'draft' || screen.id === 'table-11p')
        ) {
          const tableBox = await page.getByTestId('seat-table-container').boundingBox();
          const centerBox = await page.getByTestId('table-center-panel').boundingBox();
          expect(tableBox).not.toBeNull();
          expect(centerBox).not.toBeNull();
          const seats = page
            .getByTestId('desktop-seat-ring')
            .locator(':scope > div > [data-testid^="desktop-seat-"]');
          const seatCount = await seats.count();
          const expectedCount =
            screen.id === 'table-4p' ? 4 : screen.id === 'draft' ? 7 : 11;
          expect(seatCount).toBe(expectedCount);

          for (let i = 0; i < seatCount; i++) {
            const box = await seats.nth(i).boundingBox();
            expect(box).not.toBeNull();
            expect(box!.x).toBeGreaterThanOrEqual(tableBox!.x - 2);
            expect(box!.x + box!.width).toBeLessThanOrEqual(
              tableBox!.x + tableBox!.width + 2,
            );
            expect(rectsOverlap(box!, centerBox!, 4)).toBe(false);
          }
        }

        // Verify seat notes render ONLY when present, show private intel + swap marker, and support private guess tags
        if (screen.id === 'night-declare') {
          if (!vp.isMobile) {
            await expect(page.getByTestId('desktop-seat-notes-1')).toBeVisible();
            await expect(page.getByTestId('desktop-seat-notes-1')).toContainText('Crane #1');
            await expect(page.getByTestId('desktop-seat-notes-4')).toContainText('before swap');
            // Seat without private intel or guess takes zero notes space
            await expect(page.getByTestId('desktop-seat-notes-3')).toHaveCount(0);
          }
        }

        // Verify 5:7 aspect ratio & WebP srcset on visible cards
        if (screen.id === 'draft' || screen.id === 'night-declare' || screen.id === 'night-react') {
          const firstCardImg = page.locator('img[srcset*="card-"][srcset*="320w"]').first();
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

        // Interactive check on night-declare: open seat notes modal, set a private guess tag, and verify it shows
        if (screen.id === 'night-declare') {
          const btnId = vp.isMobile
            ? 'mobile-seat-notes-btn-3'
            : 'desktop-seat-notes-btn-3';
          await page.getByTestId(btnId).click();
          await expect(page.getByTestId('seat-notes-modal')).toBeVisible();
          await page.getByTestId('seat-notes-modal').getByRole('button', { name: 'Lotus?' }).click();
          await page.getByTestId('seat-notes-modal').getByRole('button', { name: 'Close' }).click();
          if (vp.isMobile) {
            await expect(page.getByTestId('mobile-seat-3')).toContainText('Lotus?');
          } else {
            await expect(page.getByTestId('desktop-seat-notes-3')).toContainText('Lotus?');
          }
        }

        // Verify Guidebook chapter nav stays pinned/in-view while the rules content scrolls
        if (screen.id === 'guidebook') {
          const nav = page.getByTestId('guidebook-chapter-nav');
          const scroller = page.getByTestId('guidebook-rules-scroll');
          await expect(nav).toBeVisible();
          await expect(scroller).toBeVisible();

          const beforeBox = await nav.boundingBox();
          expect(beforeBox).not.toBeNull();

          // Switch to the longest chapter ("FAQ & Tricky Cases") so scrolling is guaranteed at all 4 viewports
          await nav.getByRole('button', { name: 'FAQ & Tricky Cases' }).click();
          await page.waitForTimeout(100);

          const scrollResult = await scroller.evaluate((el) => {
            const maxScroll = el.scrollHeight - el.clientHeight;
            el.scrollTop = maxScroll;
            return { scrollTop: el.scrollTop, maxScroll };
          });
          expect(scrollResult.maxScroll).toBeGreaterThan(20);
          expect(scrollResult.scrollTop).toBeGreaterThan(20);

          const afterBox = await nav.boundingBox();
          expect(afterBox).not.toBeNull();
          expect(afterBox!.y).toBeGreaterThanOrEqual(0);
          expect(afterBox!.y + afterBox!.height).toBeLessThanOrEqual(vp.height);
          expect(Math.abs(afterBox!.y - beforeBox!.y)).toBeLessThanOrEqual(2);
        }
      });
    }
  });
}
