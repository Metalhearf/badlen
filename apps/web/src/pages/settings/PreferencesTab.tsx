import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TIME_WINDOWS, type TimeWindow } from '@badlen/shared';
import { useTheme, type ThemeMode } from '../../theme/ThemeProvider';
import { SKINS } from '../../theme/skins';
import { usePreference } from '../../lib/preferences';
import { formatDate, type DateFormat } from '../../lib/prefs';
import { formatEur, formatPct } from '../../lib/format';
import { Card, Chip, Select } from '../../components/ui';
import { signalAchievement } from '../../lib/achievements';
import i18n, { switchLanguage } from '../../i18n';

// A day past the 12th so the day/month order is unambiguous in the option previews.
const DATE_SAMPLE = new Date(Date.UTC(2026, 0, 31));

/**
 * Start fetching the course text for the language the reader is not on.
 *
 * The import is dynamic so this page never links to the Learn chunk, and it is fired
 * from hover or focus rather than on idle: that is the moment the intent to switch is
 * known. It returns immediately unless the current language's course is already in
 * the store, which only happens once Learn has been opened — so a reader who never
 * opens the course pays nothing, and one who has finds the chapter translated instead
 * of watching i18next fall back on the way back to it.
 */
function prefetchOtherCourse(): void {
  void import('../../i18n/courseBundles').then(({ courseLoaded, registerCourse }) => {
    if (!courseLoaded(i18n.language)) return;
    void registerCourse(i18n.language === 'en' ? 'fr' : 'en');
  });
}

export function PreferencesCard({ windowLabels }: { windowLabels: Record<TimeWindow, string> }) {
  const { t } = useTranslation('settings');
  const { mode, setMode, skin, setSkin } = useTheme();
  // The three of them follow the account now. The PREF_* keys stay the cache keys, so a
  // reader upgrading keeps what they had, and the non-React readers in lib/prefs.ts —
  // formatDate, the i18n bootstrap — still find what they expect where they expect it.
  const [win, setWin] = usePreference('window', '1y');
  const [dateFmt, setDateFmt] = usePreference('dateFormat', 'locale');
  const [lang, setLang] = usePreference('lang', 'fr');
  // A language is a fetch now, so it can fail. The preference is written only once
  // the strings are in: a stored `en` the app cannot display would put the reader
  // back on a language they did not pick at every reload.
  const [langFailed, setLangFailed] = useState(false);
  const themeModes: { key: ThemeMode; label: string }[] = [
    { key: 'light', label: t('preferences.theme.light') },
    { key: 'dark', label: t('preferences.theme.dark') },
    { key: 'system', label: t('preferences.theme.system') },
  ];

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('preferences.title')}</h2>
      <div className="flex flex-col gap-6">
        {/* The twelve palettes as one labelled dropdown, with the selected one drawn
            next to it. The row reads Palette [preview] [list], left to right, and the
            preview sits beside the control rather than under it so the setting stays one
            line: 58px instead of 38px, and that is the whole cost.

            Native <select> rather than the hand-rolled Select used by the rows below, and
            deliberately so: this project carries no component library, and a native
            control brings keyboard handling, the platform picker on a phone and screen
            reader support with it, where a hand-rolled listbox asks for every one of
            those back. Its cost is that the open list is drawn by the browser and so
            cannot carry the colours, which is what the preview beside it is for. The
            entries are the proper nouns alone: the row's own label already says which
            kind of thing is being picked, so repeating "Palette" twelve times only
            widens the list. */}
        <Pref
          htmlFor="pref-skin"
          label={t('preferences.skin.label')}
          help={t('preferences.skin.help')}
        >
          {/* `min-w-0`, or this pair keeps the width of its contents: `max-w-full`
              on the select measures itself against this row, so without it the row
              stayed 322px wide inside a 230px column and the list ran off the page
              at 768px. With it the select gives back what the preview does not use. */}
          <div className="flex min-w-0 items-center gap-2">
            <SkinPreview />
            <select
              id="pref-skin"
              value={skin}
              onChange={(e) => {
                // Looked up rather than cast: a select can only hand back one of its own
                // option values, and going through the catalogue is what makes that a fact
                // the compiler checks instead of an assumption.
                const next = SKINS.find((s) => s.id === e.target.value);
                if (!next) return;
                // Picking a palette is a tier-1 achievement: a feature many users never
                // find, and one choice to try.
                signalAchievement('theme_picked');
                setSkin(next.id);
              }}
              // `min-w-0` beside the width: a form control's automatic minimum is
              // its intrinsic size, which no `max-w-full` can talk it out of.
              className="w-[210px] min-w-0 max-w-full rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none pointer-coarse:min-h-11"
            >
              {SKINS.map((s) => (
                // `label` is a proper noun the app never translates, in either locale, so
                // a new palette adds no string to either file.
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </Pref>
        <Pref label={t('preferences.appearance.label')} help={t('preferences.appearance.help')}>
          <div className="flex gap-1 rounded-[var(--radius-sm)] border border-line bg-surface p-0.5">
            {themeModes.map((m) => (
              <Chip key={m.key} active={mode === m.key} onClick={() => setMode(m.key)}>
                {m.label}
              </Chip>
            ))}
          </div>
        </Pref>
        <Pref label={t('preferences.language.label')} help={t('preferences.language.help')}>
          {/* Reaching for the selector is the one moment the intent to switch is known,
              so the other language's course text is fetched here rather than on idle.
              Guarded on the course already being loaded, which only happens once Learn
              has been opened: a reader who never opens it downloads nothing extra, and
              one who has finds the chapter already translated instead of watching
              i18next fall back. Hover and focus both, so the keyboard path is covered. */}
          <div onMouseEnter={prefetchOtherCourse} onFocus={prefetchOtherCourse}>
            <Select
              value={lang}
              onChange={(v) => {
                setLangFailed(false);
                // The preference is recorded as the language lands and before it is
                // applied: the window labels next to this row read it rather than
                // i18next, so writing it afterwards left them a language behind.
                void switchLanguage(v, () => setLang(v)).then((ok) => setLangFailed(!ok));
              }}
              align="right"
              options={[
                { value: 'fr', label: 'Français' },
                { value: 'en', label: 'English' },
              ]}
            />
          </div>
        </Pref>
        {/* The language could not be fetched, so nothing changed. Said out loud, in the
            language still on screen, because a selector that quietly does nothing is
            the one failure this split must not introduce. */}
        {langFailed && (
          <p role="alert" className="-mt-3 text-sm text-negative">
            {t('common:language.switchFailed')}
          </p>
        )}
        <Pref label={t('preferences.dateFormat.label')} help={t('preferences.dateFormat.help')}>
          <Select
            value={dateFmt}
            onChange={setDateFmt}
            align="right"
            options={(['locale', 'dmy', 'iso'] as DateFormat[]).map((f) => ({
              value: f,
              label: formatDate(DATE_SAMPLE, f),
            }))}
          />
        </Pref>
        <Pref
          label={t('preferences.defaultPeriod.label')}
          help={t('preferences.defaultPeriod.help')}
        >
          <Select
            value={win}
            onChange={setWin}
            align="right"
            options={TIME_WINDOWS.map((w) => ({ value: w, label: windowLabels[w] }))}
          />
        </Pref>
      </div>
    </Card>
  );
}

/**
 * The same curve for every palette, so what is being compared is the colours and not
 * the shape. Drawn in a 104x30 box the SVG stretches to fill; the stroke is pinned to
 * 2px through `vector-effect` so the stretch does not thicken it.
 */
const PREVIEW_CURVE = '0,24 13,21 26,23 39,16 52,18 65,11 78,13 91,6 104,3';

/**
 * The allocation strip: four asset-class hues, in the proportions of a portfolio that
 * leans on equities. Enough to show the four apart, which is what it is there to say.
 */
const PREVIEW_ALLOCATION = [
  { token: '--c-equities', share: 5 },
  { token: '--c-cash', share: 3 },
  { token: '--c-bonds', share: 2 },
  { token: '--c-crypto', share: 1 },
];

/**
 * Three illustrative figures, the same in every palette: a total, a gain and a loss.
 * The total is drawn compact: the digits of an invented fortune say nothing about a
 * palette, and the width they took is what the loss needed to sit on the same line.
 *
 * The loss is the reason the pair is here at all. A palette's red is the hardest colour
 * to place: it has to carry polarity against a surface that is sometimes paper and
 * sometimes near-black, and it is the one that has gone wrong most often. Seeing it next
 * to the gain, small, before choosing, is worth more than any label around it.
 */
const PREVIEW_TOTAL = 184_320;
const PREVIEW_GAIN = 7.4;
const PREVIEW_LOSS = -1.8;

/**
 * A palette, drawn small: a figure and its two variations, the curve under them, and the
 * allocation strip below. 104px against the list's 210, so the control still has the
 * width, and the reason the row is 58px rather than 38.
 *
 * No labels: this is a swatch, not a card. Everything in it is there because a colour
 * needs somewhere to land: ink for the figure, the positive and negative tokens for the
 * pair, the brand accent for the curve, four asset hues for the strip. A word that does
 * not help judge one of those has nothing to do in 104 pixels.
 *
 * The curve is `--brand`, which is the token `NetWorthChartCard` draws its own curve and
 * its own gradient with. This box is that card in miniature — a total, its variation, the
 * curve under them — so the accent is what it has to show. It used to be `--c-equities`,
 * an asset-class hue whose home is the strip below and the Evolution chart, and which the
 * headline card never draws: the swatch was promising a green curve on twelve palettes
 * that would go on to draw the accent. That token also sank under 3:1 against its own
 * surface in ayu, catppuccin and solarized light (2.42, 2.75, 2.97), where `--brand`
 * clears it in all twenty-four combinations, 5.14 at its worst. `skinPreviewContrast.test.ts`
 * measures that against the stylesheet and fails under the floor.
 *
 * Every colour comes from `index.css`, none from this file. The box carries `data-skin`
 * and the reader's own `data-theme`, so the palette's block for the appearance they are
 * actually in applies to it: those are attribute selectors, so a `[data-skin='<id>']`
 * pair of blocks paints one box the same way it paints the document. Showing the light
 * variant to a reader in dark was the previous shape, and it meant twelve white boxes
 * that matched nothing they would go on to see. The theme comes from the provider rather
 * than from the DOM, so flipping the appearance repaints the preview in the same render.
 *
 * It shows what a name cannot: whether a palette's curve and its red hold up against its
 * own surface. Some do that better than others, and seeing it before choosing is the point.
 *
 * Decorative, and marked so. The `select` next to it is the control, it carries the
 * whole meaning of the row, and a screen reader has nothing to gain from a drawing of
 * colours it cannot convey.
 */
function SkinPreview() {
  const { skin, theme } = useTheme();
  // Two previews on one page would otherwise share a gradient id, and the second would
  // paint with the first one's colours.
  const gradient = useId();

  return (
    <div
      aria-hidden="true"
      data-skin={skin}
      data-theme={theme}
      data-testid="skin-preview"
      className="flex h-[58px] w-[104px] shrink-0 flex-col overflow-hidden rounded-[6px] border border-line bg-surface"
    >
      {/* `nowrap` on all three: the percent sign is separated by an ordinary space in
          both locales, so 104px will break "+7,4 %" across two lines given the chance,
          and a swatch two lines tall stops being a swatch. */}
      <div className="flex items-baseline justify-between gap-[2px] whitespace-nowrap px-[4px] pt-[3px] text-[8px] leading-tight">
        {/* The one place the 12px phone floor is refused. This is not text to read,
            it is a drawing of the app at 104 by 58px, marked `aria-hidden` because a
            screen reader has nothing to get from a picture of colours. The three
            figures are `nowrap` inside 104px, which the comment above says is
            already tight: at 12px the total alone runs the row past the box and
            `overflow-hidden` cuts it. Raising it would mean redrawing the swatch,
            which is a decision about the palette preview, not about a text floor. */}
        <span className="text-[10px] font-medium tracking-tight text-ink">
          {formatEur(PREVIEW_TOTAL, { compact: true, decimals: 0 })}
        </span>
        <span className="text-positive">{formatPct(PREVIEW_GAIN)}</span>
        <span className="text-negative">{formatPct(PREVIEW_LOSS)}</span>
      </div>
      <svg viewBox="0 0 104 30" preserveAspectRatio="none" className="min-h-0 flex-1">
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: 'var(--brand)', stopOpacity: 0.32 }} />
            <stop offset="100%" style={{ stopColor: 'var(--brand)', stopOpacity: 0 }} />
          </linearGradient>
        </defs>
        <polygon points={`0,30 ${PREVIEW_CURVE} 104,30`} fill={`url(#${gradient})`} />
        <polyline
          points={PREVIEW_CURVE}
          fill="none"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          style={{ stroke: 'var(--brand)' }}
        />
      </svg>
      <div className="flex h-1">
        {PREVIEW_ALLOCATION.map(({ token, share }) => (
          <span key={token} style={{ background: `var(${token})`, flex: share }} />
        ))}
      </div>
    </div>
  );
}

function Pref({
  label,
  help,
  htmlFor,
  children,
}: {
  label: string;
  help: string;
  /**
   * The id of a native control in this row. Given one, the visible label becomes a real
   * `<label>`: clicking the text focuses the control and the accessible name is the one
   * on screen. The rows driven by the hand-rolled Select cannot take it, since what they
   * would point at is a button.
   */
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-sm font-medium">
            {label}
          </label>
        ) : (
          <p className="text-sm font-medium">{label}</p>
        )}
        <p className="text-xs text-ink-faint">{help}</p>
      </div>
      {children}
    </div>
  );
}
