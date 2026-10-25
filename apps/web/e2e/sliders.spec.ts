/**
 * Every range slider in the app, dragged by a finger, asserting the value moved: a slider
 * can be spelt right (`touchFloor.test.tsx`) and big enough (`tools/touch.mjs`) and still
 * not follow a drag.
 *
 * The report that prompted it was Firefox's responsive design mode
 * ([Bugzilla 1709051](https://bugzilla.mozilla.org/show_bug.cgi?id=1709051)), which no
 * page can work around and this cannot see. It guards Chromium.
 *
 *     components/tools/toolkit.tsx     SplitSlider, two of them on the wealth simulator
 *     components/tools/MonteCarlo.tsx  three, on the Monte Carlo tool
 *     components/goals/GoalDialog.tsx  the horizon, inside a dialog
 *     components/goals/CushionDialog.tsx  the months covered, inside a dialog
 *
 * The tool pages are read for every range input, so a new slider is dragged unedited.
 *
 * WHAT THIS CANNOT SEE:
 *
 * - **One engine.** The gesture goes through CDP, Chromium only; a synthetic `TouchEvent`
 *   never passes the gesture recognizer, which is what takes a drag away.
 * - **An emulated finger**: one point, no radius, no jitter.
 * - **The value, not the following**: a drag that lurches but ends right passes.
 * - **Not in `pnpm test`**: it runs nightly on `main`, on a `v*` tag, on
 *   `workflow_dispatch`, and with the `e2e` label.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { goalsFr, loginDemo } from './helpers';

/**
 * A tablet, with the coarse pointer that turns the 36px floor on: `hasTouch` makes
 * `(pointer: coarse)` match (checked below). Tablet width, because `loginDemo` waits on a
 * sidebar link that folds away on a phone.
 */
test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true });

/** Refuses to measure a browser whose pointer is not the one under test. */
async function expectACoarsePointer(page: Page): Promise<void> {
  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  expect(coarse, 'the context lost `hasTouch`: every pointer-coarse rule is inert').toBe(true);
}

/**
 * The gesture's travel, drift off the straight line, and sample count. The drift matters:
 * a drag the browser reads as the start of a vertical pan is how a slider stops following.
 */
const TRAVEL = 90;
const DRIFT = 8;
const STEPS = 18;

/** A frame, the cadence a finger is sampled at. */
const FRAME_MS = 16;

/**
 * Drags `control` with one finger towards the far end of its own range, so a slider at its
 * maximum is not pushed against the stop.
 */
async function dragWithFinger(page: Page, control: Locator): Promise<void> {
  // Centred first: near an edge the gesture lacks room, and `elementFromPoint` answers
  // `null` outside the viewport.
  await control.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const start = await control.evaluate((el: HTMLInputElement) => {
    const rect = el.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const value = Number(el.value);
    const min = Number(el.min);
    const max = Number(el.max);
    return {
      x,
      y,
      // Hit-tested in the same turn the box was measured.
      onTarget: document.elementFromPoint(x, y) === el,
      towards: value - min <= max - value ? 1 : -1,
    };
  });
  expect(start.onTarget, 'the finger has to land on the slider and not on what covers it').toBe(
    true,
  );

  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: start.x, y: start.y, id: 1 }],
    });
    for (let step = 1; step <= STEPS; step += 1) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          {
            x: start.x + (TRAVEL * start.towards * step) / STEPS,
            y: start.y + (DRIFT * step) / STEPS,
            id: 1,
          },
        ],
      });
      await page.waitForTimeout(FRAME_MS);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** The one assertion this file makes, of one slider. */
async function expectAFingerMovesIt(page: Page, control: Locator, what: string): Promise<void> {
  const before = await control.inputValue();
  await dragWithFinger(page, control);
  await expect
    .poll(() => control.inputValue(), { message: `${what} did not follow a finger` })
    .not.toBe(before);
}

/** Every range input of a page that has finished rendering, dragged one after the other. */
async function expectEverySliderFollows(page: Page, what: string): Promise<void> {
  const sliders = page.locator('input[type="range"]');
  await expect(sliders.first()).toBeVisible();
  const count = await sliders.count();
  expect(count, `${what} should hold at least one slider`).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    await expectAFingerMovesIt(page, sliders.nth(index), `${what}, slider ${index + 1}`);
  }
}

test.describe('sliders under a finger', () => {
  test('the wealth simulator follows a finger', async ({ page }) => {
    await loginDemo(page);
    await expectACoarsePointer(page);
    await page.goto('/outils/simulateur-patrimoine');
    await expectEverySliderFollows(page, 'the wealth simulator');
  });

  test('the Monte Carlo tool follows a finger', async ({ page }) => {
    await loginDemo(page);
    await expectACoarsePointer(page);
    await page.goto('/outils/monte-carlo');
    await expectEverySliderFollows(page, 'the Monte Carlo tool');
  });

  test('the cushion dialog follows a finger', async ({ page }) => {
    await loginDemo(page);
    await expectACoarsePointer(page);
    await page.goto('/objectifs');
    // The demo's cushion card, by its anchor id: every project row has a pencil of the
    // same name, and the list may render before the card. Nothing is saved.
    const cushionCard = page.locator('#matelas');
    await expect(cushionCard).toBeVisible();
    await cushionCard.getByRole('button', { name: goalsFr.cushion.filled.edit }).click();
    // By id: the shell's navigation drawer also answers to `dialog`.
    const months = page.locator('#cushion-months');
    await expect(months).toBeVisible();
    await expectAFingerMovesIt(page, months, 'the cushion dialog');
    await page.keyboard.press('Escape');
  });

  test('the goal dialog follows a finger', async ({ page }) => {
    await loginDemo(page);
    await expectACoarsePointer(page);
    await page.goto('/objectifs');
    await page.getByRole('button', { name: goalsFr.goal.add }).first().click();
    // By id, for the reason given above.
    const horizon = page.locator('#goal-horizon');
    await expect(horizon).toBeVisible();
    await expectAFingerMovesIt(page, horizon, 'the goal dialog');
    await page.keyboard.press('Escape');
  });
});
