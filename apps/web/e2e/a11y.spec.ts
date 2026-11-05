import { mkdirSync, writeFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { ACCOUNT_CATEGORIES } from '@badlen/shared';
import { test, expect, type Page } from '@playwright/test';
import { loginDemo, APP_ROUTES, PUBLIC_ROUTES } from './helpers';

/**
 * The accessibility audit: axe-core run on every page, in the real browser, so a new page
 * arrives audited. One test signed out and one per section signed in, rather than one per
 * route: a violation names its page either way, and a timeout names a section. Only `critical` and `serious` fail; the long tail
 * is counted and reported, since a suite failing on all of it gets switched off.
 */

/** WCAG 2.1 A and AA. `best-practice` is measured too, see BEST_PRACTICE below. */
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** axe's own house rules: reported beside WCAG, never failing the run. */
const BEST_PRACTICE = 'best-practice';

/** The two impacts that fail: what axe calls a blocker or close to one. */
const FAILING_IMPACTS = ['critical', 'serious'] as const;

/**
 * Rules that fail whatever impact axe gives them. `heading-order` is `moderate`, and two
 * pages once announced an h1 then an h3; the tree was driven to zero and this keeps it so.
 */
const GATED_RULES = ['heading-order'];

/**
 * Measured, reported, and not gated: `color-contrast`, whose every node is a colour, a
 * design decision for the palette's owner. Each ink is compliant on the ground it was tuned
 * for; the rest costs a new token across every palette or a change of hierarchy.
 */
const REPORTED_NOT_GATED = ['color-contrast'];

/**
 * Every animation fast-forwarded: axe reads colour mid-fade (`.animate-rise`), which made
 * the contrast count drift between runs.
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
 * Navigates, waits for the page to finish rendering, and runs axe. axe on an empty `#root`
 * reports a clean page, and on `domcontentloaded` alone the transactions page's selects
 * are not there yet, hence `networkidle`.
 */
async function auditRoute(page: Page, route: string): Promise<PageAudit> {
  await page.goto(route, { waitUntil: 'domcontentloaded' });
  // Named, so a timeout says which page was open.
  await expect(page.locator('#root > *').first(), route).toBeVisible();
  await page.waitForLoadState('networkidle');
  // On a loaded machine `networkidle` lands before a lazy route mounts, and axe audits its
  // "Chargement…". The same quiet that `waitForContent` in tools/lib/badlen-page.mjs asks for.
  await page.waitForFunction(() => {
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };
    return ![...document.querySelectorAll('body *')].some(
      (el) =>
        shown(el) &&
        (el.matches('.skeleton, [aria-busy="true"]') ||
          (el.children.length === 0 &&
            /^(chargement|loading)\b/i.test(el.textContent?.trim() ?? ''))),
    );
  });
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

/** The machine-readable copy, under the gitignored results directory. */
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

/** The signed-in routes by section, so no one test carries all seventy-odd pages. */
const NAMED: Record<string, string> = { apprendre: 'learn', outils: 'tools', reglages: 'settings' };

const SECTIONS = new Map<string, string[]>();
for (const route of APP_ROUTES) {
  const first = route.split(/[/?]/)[1]!;
  const name =
    NAMED[first] ??
    (first === 'ajouter' || (ACCOUNT_CATEGORIES as readonly string[]).includes(first)
      ? 'accounts'
      : 'the rest');
  SECTIONS.set(name, [...(SECTIONS.get(name) ?? []), route]);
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

  for (const [name, routes] of SECTIONS)
    test(`the pages behind the sign-in: ${name}`, async ({ page }) => {
      // Twenty-odd pages audited: the default budget is for one.
      test.setTimeout(600_000);
      await loginDemo(page);

      // A tab per page: the dev server serves each module as its own request, and Chromium
      // budgets those per renderer, so a tab past nineteen pages answered everything with
      // net::ERR_INSUFFICIENT_RESOURCES (an empty `#root`). The tab inherits the session.
      const audits: PageAudit[] = [];
      for (const route of routes) {
        const tab = await page.context().newPage();
        try {
          audits.push(await auditRoute(tab, route));
        } finally {
          await tab.close();
        }
      }

      console.log(report(`Accessibility, signed in as the demo account (${name}):`, audits));
      writeReport(`app-${name.replace(' ', '-')}`, audits);

      const found = blockers(audits);
      expect(found, found.join('\n')).toEqual([]);
    });
});
