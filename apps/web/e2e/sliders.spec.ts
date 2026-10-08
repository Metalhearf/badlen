/**
 * Every range slider in the app, dragged by a finger, asserting the value moved.
 *
 * It exists because nothing asked that question. `src/test/touchFloor.test.tsx` reads the
 * sources and proves the 44px floor is spelt right; `tools/touch.mjs` opens the app on a
 * touch device and proves the target is big enough to hit. A control that is spelt right,
 * is big enough, and does nothing under a finger passes both of them. That is exactly the
 * shape of the report these tests were written for: the thumb teleports to a tap and does
 * not follow a drag.
 *
 * **It would not have caught the report that prompted it, and that is the first thing to
 * know about it.** That one turned out to be Firefox's responsive design mode translating
 * a mouse into a finger, which is
 * [Bugzilla 1709051](https://bugzilla.mozilla.org/show_bug.cgi?id=1709051), open against
 * the developer tool, reproducible on MDN's own range page, with no workaround a page can
 * apply. Nothing was changed in the product for it. This file is the guard that was
 * missing anyway, and it guards Chromium.
 *
 * The four places a slider lives, and all of them are below:
 *
 *     components/tools/toolkit.tsx     SplitSlider, two of them on the wealth simulator
 *     components/tools/MonteCarlo.tsx  three, on the Monte Carlo tool
 *     components/goals/GoalDialog.tsx  the horizon, inside a dialog
 *     components/goals/CushionDialog.tsx  the months covered, inside a dialog
 *
 * The two tool pages are read for every range input they hold rather than by a count, so
 * a slider added to either is dragged here without this file being edited.
 *
 * WHAT THIS CANNOT SEE, and none of it is a detail:
 *
 * - **One engine.** The gesture is dispatched through the Chrome DevTools Protocol, which
 *   is Chromium only. Playwright's `touchscreen` can tap and nothing else, and WebKit and
 *   Firefox have no `newCDPSession`. A `TouchEvent` built in page JavaScript would run in
 *   all three and prove nothing in any of them: it is handed straight to the renderer and
 *   never passes the gesture recognizer, which is the thing that takes a drag away. So a
 *   slider that fails only on Safari or on Firefox for Android fails silently here.
 * - **An emulated finger.** One point, no radius, no pressure, no jitter, and a path drawn
 *   by arithmetic. A real thumb is none of those.
 * - **The value, not the following.** It asserts where the slider ended up, not that the
 *   thumb tracked the finger frame by frame. A drag that lurches, drops half its moves or
 *   lands a frame late passes.
 * - **It is not in the local quality gate.** `pnpm test` never runs the end-to-end suite.
 *   This runs nightly on `main`, on a `v*` tag, on `workflow_dispatch`, and on a pull
 *   request carrying the `e2e` label.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { goalsFr, loginDemo } from './helpers';

/**
 * A tablet, with the coarse pointer that turns the 44px floor on.
 *
 * `hasTouch` is what makes `(pointer: coarse)` match, and it is asked of the browser below
 * rather than assumed. The width is the tablet rather than a phone because the sidebar
 * folds away below it and `loginDemo` waits on a sidebar link: the pointer is what this
 * file is about, and the viewport only has to be one where the app is whole.
 */
test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true });

/** Refuses to measure a browser whose pointer is not the one under test. */
async function expectACoarsePointer(page: Page): Promise<void> {
  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  expect(coarse, 'the context lost `hasTouch`: every pointer-coarse rule is inert').toBe(true);
}

/**
 * The gesture: how far the finger travels, how far it wanders off the straight line on the
 * way, and how many positions it is reported at.
 *
 * The drift is the point of the drift. A finger never draws a horizontal line, and a drag
 * the browser reads as the beginning of a vertical pan is precisely how a slider stops
 * responding. A test that only ever drags along the axis would not notice.
 */
const TRAVEL = 90;
const DRIFT = 8;
const STEPS = 18;

/** A frame, which is the cadence a finger is sampled at. Not a guess about the machine. */
const FRAME_MS = 16;

/**
 * Drags `control` with one finger and leaves it where the drag ended.
 *
 * Towards the far end of its own range, so a slider already sitting at its maximum is
 * dragged down rather than pushed against the stop and reported as broken.
 */
async function dragWithFinger(page: Page, control: Locator): Promise<void> {
  // Centred in the viewport first: a control near an edge has less room than the gesture
  // needs, and `elementFromPoint` answers `null` outside the viewport, which reads exactly
  // like something else being on top of it.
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
      // The hit test and the rectangle have to be read in the same turn: a box measured in
      // Node and hit-tested a round trip later is a box the page may already have moved.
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
    // The demo account is seeded with a cushion, so the card is the filled one and its
    // pencil is the way in. Nothing is saved: the dialog is opened, dragged and dismissed.
    //
    // Scoped to the cushion card by its anchor id: every project row carries a pencil under
    // the same name, the list renders as soon as the goals answer while the card also waits
    // on the questionnaire, so the first "Modifier" on the page is a project's and the walk
    // opens the wrong dialog.
    const cushionCard = page.locator('#matelas');
    await expect(cushionCard).toBeVisible();
    await cushionCard.getByRole('button', { name: goalsFr.cushion.filled.edit }).click();
    // Addressed by its id rather than through a `getByRole('dialog')` scope: the id is
    // unique in the document, and the shell keeps a navigation drawer that answers to that
    // role too, so the scope would be the ambiguous half of the query rather than its
    // careful half. Waiting on the slider is also what proves the right panel opened.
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
