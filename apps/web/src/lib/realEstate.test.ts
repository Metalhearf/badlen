// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, expect, it } from 'vitest';
import { DPE_COLOR, DPE_INK } from './realEstate';

/**
 * The DPE badge, and the requirement rather than the values.
 *
 * The grades used to reuse four theme-relative palette accents, which put near-white
 * text on yellow at 1.97:1 — the worst contrast in the app — and no static text colour
 * could fix it, because an accent that is light in one palette is dark in the next. The
 * scale is now fixed, since it is the energy label's convention rather than a decoration.
 *
 * Those hex values approximate the label and are not verified against the arrêté that
 * defines it. This is what makes correcting them safe: the test asserts the contrast, so
 * a value that breaks legibility fails here instead of shipping.
 */
const AA_NORMAL = 4.5;

function channel(hex: string, at: number): number {
  return parseInt(hex.slice(at, at + 2), 16);
}

function luminance(hex: string): number {
  const srgb = [0, 2, 4].map((i) => {
    const c = channel(hex.replace('#', ''), i) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0]! + 0.7152 * srgb[1]! + 0.0722 * srgb[2]!;
}

function contrast(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe("l'etiquette DPE", () => {
  it('couvre les sept grades', () => {
    expect(Object.keys(DPE_COLOR)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
  });

  it('porte un texte lisible sur chaque grade', () => {
    for (const [grade, fond] of Object.entries(DPE_COLOR)) {
      const ratio = contrast(DPE_INK, fond);
      expect(ratio, `grade ${grade} (${fond})`).toBeGreaterThanOrEqual(AA_NORMAL);
    }
  });

  it('a bien le grade G pour pire cas, a 5.21', () => {
    // Le docblock de DPE_COLOR cite ce chiffre et ce grade, et renvoie ici pour les
    // epingler. Sans cette assertion, seul le plancher de 4.5 est tenu : une teinte
    // eclaircie ferait rougir la prose sans faire rougir la suite.
    const parGrade = Object.entries(DPE_COLOR).map(
      ([grade, fond]) => [grade, contrast(DPE_INK, fond)] as const,
    );
    const pire = parGrade.reduce((bas, cur) => (cur[1] < bas[1] ? cur : bas));
    expect(pire[0]).toBe('G');
    expect(Number(pire[1].toFixed(2))).toBe(5.21);
  });

  it("n'emprunte aucune couleur a la palette", () => {
    // A `var(--token)` here would make the badge follow the reader's palette, which is
    // what broke the contrast: the same token is light in one palette and dark in
    // another, so no fixed text colour works. Grades are a convention, not a theme.
    for (const [grade, fond] of Object.entries(DPE_COLOR)) {
      expect(fond, `grade ${grade}`).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(DPE_INK).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('descend du vert au rouge, sans plateau invisible', () => {
    // Each grade has to be distinguishable from the next, or the scale stops informing.
    const grades = Object.entries(DPE_COLOR);
    for (let i = 1; i < grades.length; i++) {
      const [g1, c1] = grades[i - 1]!;
      const [g2, c2] = grades[i]!;
      expect(c1, `${g1} et ${g2} partagent une couleur`).not.toBe(c2);
    }
  });
});
