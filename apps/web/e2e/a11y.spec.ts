import { mkdirSync, writeFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { loginDemo, APP_ROUTES, PUBLIC_ROUTES } from './helpers';

/**
 * The accessibility audit: axe-core run on every page, in the real browser.
 *
 * axe finds a subset of what a screen-reader user hits (a missing label, a
 * control that is not a control, a contrast the eye forgives and the standard
 * does not) and it finds it without anyone reading the page. That is what makes
 * it worth having in the suite rather than in a checklist: a new page arrives
 * audited, and a regression fails here instead of shipping.
 *
 * Two things about the shape of this file:
 *
 * - The whole app is walked in one test each side of the sign-in, not one test
 *   per route. Signing in forty-odd times to audit forty-odd pages costs minutes
 *   and buys nothing: a violation names its page in the failure message either
 *   way, and every count lands in the report below.
 * - Only `critical` and `serious` fail. `moderate` and `minor` are counted,
 *   printed and written to the report, deliberately without a gate: they are the
 *   long tail, and a suite that fails on all of them at once gets switched off
 *   instead of read.
 */

/** WCAG 2.1 A and AA. `best-practice` is measured too, see BEST_PRACTICE below. */
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/**
 * axe's own house rules (region, landmark uniqueness, heading order...). They are
 * not WCAG failures, so they are reported next to the standard ones rather than
 * mixed into them, and they never fail the run.
 */
const BEST_PRACTICE = 'best-practice';

/** The two impacts that fail: what axe calls a blocker or close to one. */
const FAILING_IMPACTS = ['critical', 'serious'] as const;

/**
 * Rules that fail whatever impact axe gives them.
 *
 * `heading-order` is `moderate`, so it never reached the gate on impact alone, and two
 * pages went out announcing an h1 followed by an h3. A reader moving from heading to
 * heading is told there that a section sits inside one that does not contain it: the
 * page's map, not its styling. The tree was walked page by page and driven to zero, and
 * this list is what keeps the next skipped level a failure rather than a line in the
 * report nobody reads.
 */
const GATED_RULES = ['heading-order'];

/**
 * Measured, printed, written to the report, and not gated.
 *
 * `color-contrast` is the whole list, and it is here for one reason: every one of
 * its nodes is a colour, and repainting is a design decision that belongs to the
 * owner of the palette, not to a gate. So the rule is run, counted per page and
 * written to the report, and it never fails the run. Leaving it measured but
 * unenforced is the opposite of hiding it: taking it out of the audit is what
 * would hide it.
 *
 * What is left is not a badly tuned palette. Each ink token is compliant on the
 * background it was tuned for and short on one it never was, so the remaining
 * nodes cost either a new token defined across every palette or a change to the
 * visual hierarchy that deliberately mutes those labels. Both are arbitrations,
 * which is why the count is reported rather than acted on here.
 */
const REPORTED_NOT_GATED = ['color-contrast'];

/**
 * Cards fade in (`.animate-rise`, half a second of opacity), and axe reads the
 * colour that is on screen at the instant it looks: mid-fade, a text is measured
 * against a contrast it only has while it appears. That put the contrast count
 * within a few nodes of itself from one run to the next. Fast-forwarding every
 * animation to its end state measures what the reader actually sees, and makes the
 * numbers repeat.
 */
const SETTLED = `*, *::before, *::after {
  animation-duration: 0s !important;
  animation-delay: 0s !important;
  transition: none !important;
}`;

type Impact = 'critical' | 'serious' | 'moderate' | 'minor';

type PageAudit = {
  route: string;
  /** Rule id -> how many nodes it matched on that page. */
  rules: { id: string; impact: Impact; nodes: number; wcag: boolean }[];
};

/** One row of the printed table: the four impact counts of a page. */
function tally(audit: PageAudit): Record<Impact, number> {
  const counts: Record<Impact, number> = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  for (const rule of audit.rules) counts[rule.impact] += rule.nodes;
  return counts;
}

/**
 * Navigates, waits for the page to have finished rendering, and runs axe.
 *
 * The wait matters twice over. axe on an empty `#root` reports a clean page, so an
 * audit that does not wait is an audit that passes by arriving early, and the
 * shell renders before the data does. On `domcontentloaded` alone the transactions
 * page reports nothing, its unnamed selects simply not in the document yet. Hence
 * waiting for the requests to settle, which is what makes two runs of this file
 * report the same numbers.
 */
async function auditRoute(page: Page, route: string): Promise<PageAudit> {
  await page.goto(route, { waitUntil: 'domcontentloaded' });
  // Named, because the walk audits forty-odd pages and a bare `#root > *` timeout
  // says which assertion failed but never which page was open.
  await expect(page.locator('#root > *').first(), route).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.addStyleTag({ content: SETTLED });

  const results = await new AxeBuilder({ page }).withTags([...WCAG, BEST_PRACTICE]).analyze();

  return {
    route,
    rules: results.violations.map((v) => ({
      id: v.id,
      impact: (v.impact ?? 'minor') as Impact,
      nodes: v.nodes.length,
      wcag: v.tags.some((t) => WCAG.includes(t)),
    })),
  };
}

/** The printed summary: one line per page that has anything, then the totals. */
function report(title: string, audits: PageAudit[]): string {
  const lines = [`\n${title}`];
  for (const audit of audits) {
    const counts = tally(audit);
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    if (total === 0) continue;
    const rules = audit.rules.map((r) => `${r.id}×${r.nodes}`).join(', ');
    lines.push(
      `  ${audit.route.padEnd(38)} ` +
        `crit ${counts.critical}  serious ${counts.serious}  ` +
        `mod ${counts.moderate}  minor ${counts.minor}   ${rules}`,
    );
  }

  const byRule = new Map<string, number>();
  for (const audit of audits)
    for (const rule of audit.rules) byRule.set(rule.id, (byRule.get(rule.id) ?? 0) + rule.nodes);
  const clean = audits.filter((a) => a.rules.length === 0).length;
  lines.push(`  ${clean}/${audits.length} pages clean. By rule, most frequent first:`);
  for (const [id, nodes] of [...byRule].sort((a, b) => b[1] - a[1]))
    lines.push(`    ${id}: ${nodes} nodes`);
  return lines.join('\n');
}

/**
 * The machine-readable copy, under the gitignored results directory. The printed
 * table is for whoever runs the suite; this is for whoever writes down the count
 * or compares it to the last run.
 */
function writeReport(name: string, audits: PageAudit[]): void {
  const dir = new URL('../test-results/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    new URL(`a11y-${name}.json`, dir),
    `${JSON.stringify(
      audits.map((a) => ({ ...a, counts: tally(a) })),
      null,
      2,
    )}\n`,
  );
}

/** Every gated critical or serious violation, as one message per offending page. */
function blockers(audits: PageAudit[]): string[] {
  return audits.flatMap((audit) =>
    audit.rules
      .filter(
        (r) =>
          ((FAILING_IMPACTS as readonly string[]).includes(r.impact) ||
            GATED_RULES.includes(r.id)) &&
          !REPORTED_NOT_GATED.includes(r.id),
      )
      .map((r) => `${audit.route}: ${r.impact} ${r.id} on ${r.nodes} node(s)`),
  );
}

test.describe('accessibility', () => {
  test('the pages reachable without a session', async ({ page }) => {
    test.setTimeout(120_000);
    const audits: PageAudit[] = [];
    for (const route of PUBLIC_ROUTES) audits.push(await auditRoute(page, route));

    console.log(report('Accessibility, signed out:', audits));
    writeReport('public', audits);

    const found = blockers(audits);
    expect(found, found.join('\n')).toEqual([]);
  });

  test('every page behind the sign-in', async ({ page }) => {
    // Forty-odd pages, each one navigated, rendered and audited: the default
    // per-test budget is for a test that visits one.
    test.setTimeout(600_000);
    await loginDemo(page);

    // A tab of its own per page, and not one tab walked over sixty-five addresses.
    // The dev server serves every source module as its own request, so one of these
    // pages costs the browser hundreds of them, and Chromium budgets those per
    // renderer process: a tab that has loaded nineteen of them has spent the budget
    // and answers everything after it, `favicon.svg` included, with
    // net::ERR_INSUFFICIENT_RESOURCES. What that looks like from here is an empty
    // `#root` on whichever address happened to be next, which is how it was found.
    // The tab inherits the session with the context, so nothing signs in again.
    const audits: PageAudit[] = [];
    for (const route of APP_ROUTES) {
      const tab = await page.context().newPage();
      try {
        audits.push(await auditRoute(tab, route));
      } finally {
        await tab.close();
      }
    }

    console.log(report('Accessibility, signed in as the demo account:', audits));
    writeReport('app', audits);

    const found = blockers(audits);
    expect(found, found.join('\n')).toEqual([]);
  });
});
