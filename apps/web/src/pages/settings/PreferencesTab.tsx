import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { GRADIENTS, TIME_WINDOWS, type TimeWindow } from '@badlen/shared';
import { useTheme, type ThemeMode } from '../../theme/ThemeProvider';
import { COLOR_VISIONS, SKINS } from '../../theme/skins';
import { familyHue, POCKET_OF } from '../../lib/wealthScreen';
import { formatDate, useGradient, usePreference, type DateFormat } from '../../lib/preferences';
import { formatEur, formatPct } from '../../lib/format';
import { Card, Chip, Select, Switch } from '../../components/ui';
import { signalAchievement } from '../../lib/achievements';
import i18n, { switchLanguage } from '../../i18n';

// A day past the 12th so the day/month order is unambiguous in the option previews.
const DATE_SAMPLE = new Date(Date.UTC(2026, 0, 31));

/**
 * Start fetching the course text for the language the reader is not on.
 *
 * The import is dynamic so this page never links to the Learn chunk, and it is fired from
 * hover or focus rather than on idle: that is the moment the intent to switch is known. It
 * returns immediately unless the current language's course is already in the store, so a
 * reader who never opens the course pays nothing.
 */
function prefetchOtherCourse(): void {
  void import('../../i18n/courseBundles').then(({ courseLoaded, registerCourse }) => {
    if (!courseLoaded(i18n.language)) return;
    void registerCourse(i18n.language === 'en' ? 'fr' : 'en');
  });
}

export function PreferencesCard({ windowLabels }: { windowLabels: Record<TimeWindow, string> }) {
  const { t } = useTranslation('settings');
  const { mode, setMode, skin, setSkin, vision, setVision } = useTheme();
  // The three of them follow the account now. The PREF_* keys stay the cache keys, so a
  // reader upgrading keeps what they had, and the plain readers of lib/preferences.ts --
  // formatDate, the i18n bootstrap, still find what they expect where they expect it.
  const [win, setWin] = usePreference('window', '1y');
  const [dateFmt, setDateFmt] = usePreference('dateFormat', 'locale');
  const [lang, setLang] = usePreference('lang', 'fr');
  const [gradient, setGradient] = useGradient();
  // A language is a fetch now, so it can fail. The preference is written only once
  // the strings are in: a stored `en` the app cannot display would put the reader
  // back on a language they did not pick at every reload.
  const [langFailed, setLangFailed] = useState(false);
  const themeModes: { key: ThemeMode; label: string }[] = [
    { key: 'light', label: t('preferences.theme.light') },
    { key: 'dark', label: t('preferences.theme.dark') },
    { key: 'system', label: t('preferences.theme.system') },
  ];
  const visionLabels = {
    protan: t('preferences.vision.protan'),
    deutan: t('preferences.vision.deutan'),
    tritan: t('preferences.vision.tritan'),
  };

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('preferences.title')}</h2>
      <div className="flex flex-col gap-6">
        {/* The palettes as one labelled dropdown, with the selected one drawn beside the
            control rather than under it, so the setting stays one line.

            Native `<select>` rather than the hand-rolled Select used by the rows below:
            this project carries no component library, and a native control brings keyboard
            handling, the platform picker on a phone and screen reader support with it. Its
            cost is that the open list is drawn by the browser and cannot carry the
            colours, which is what the preview beside it is for. */}
        <Pref
          htmlFor="pref-skin"
          label={t('preferences.skin.label')}
          help={t('preferences.skin.help')}
        >
          {/* `min-w-0`, or this pair keeps the width of its contents and the list runs off
              a narrow page: `max-w-full` on the select measures itself against this row. */}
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
              // No width of its own: a native select is already as wide as its widest
              // option, the hugging the triggers under it do. `min-w-0`, or that
              // intrinsic width outranks `max-w-full`.
              className="min-w-0 max-w-full rounded-[var(--radius-sm)] border bg-surface px-3 py-1.5 text-sm text-ink-soft hover:text-ink pointer-coarse:min-h-9"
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
        <Pref label={t('preferences.gradient.label')} help={t('preferences.gradient.help')}>
          <Select
            value={gradient}
            onChange={setGradient}
            ariaLabel={t('preferences.gradient.label')}
            align="right"
            options={GRADIENTS.map((g) => ({ value: g, label: t(`preferences.gradient.${g}`) }))}
          />
        </Pref>
        <Pref label={t('preferences.appearance.label')}>
          <div className="flex gap-1 rounded-[var(--radius-sm)] field-border control-fill border bg-surface p-0.5">
            {themeModes.map((m) => (
              <Chip key={m.key} active={mode === m.key} onClick={() => setMode(m.key)}>
                {m.label}
              </Chip>
            ))}
          </div>
        </Pref>
        <Pref label={t('preferences.vision.label')} help={t('preferences.vision.help')}>
          <div className="ml-auto flex min-w-0 items-center gap-2">
            {vision !== 'theme' && (
              <>
                <VisionPreview />
                <select
                  id="pref-vision"
                  aria-label={t('preferences.vision.label')}
                  value={vision}
                  onChange={(e) => {
                    const next = COLOR_VISIONS.find((v) => v === e.target.value);
                    if (next) setVision(next);
                  }}
                  className="min-w-0 max-w-full rounded-[var(--radius-sm)] border bg-surface px-3 py-1.5 text-sm text-ink-soft hover:text-ink pointer-coarse:min-h-9"
                >
                  {COLOR_VISIONS.filter((v) => v !== 'theme').map((v) => (
                    <option key={v} value={v}>
                      {visionLabels[v]}
                    </option>
                  ))}
                </select>
              </>
            )}
            <Switch
              checked={vision !== 'theme'}
              // Switching on starts on deuteranopia, the most common of the three.
              onChange={(on) => setVision(on ? 'deutan' : 'theme')}
              label={t('preferences.vision.label')}
              controls={vision !== 'theme' ? 'pref-vision' : undefined}
            />
          </div>
        </Pref>
        <Pref label={t('preferences.language.label')}>
          {/* Reaching for the selector is the one moment the intent to switch is known.
              Hover and focus both, so the keyboard path is covered. */}
          <div onMouseEnter={prefetchOtherCourse} onFocus={prefetchOtherCourse}>
            <Select
              value={lang}
              ariaLabel={t('preferences.language.label')}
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
        <Pref label={t('preferences.dateFormat.label')}>
          <Select
            value={dateFmt}
            onChange={setDateFmt}
            ariaLabel={t('preferences.dateFormat.label')}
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
            ariaLabel={t('preferences.defaultPeriod.label')}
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
 * Three illustrative figures, the same in every palette: a total, a gain and a loss. The
 * total is drawn compact, the digits of an invented fortune saying nothing about a palette
 * and the width they took being what the loss needs to sit on the same line.
 *
 * The loss is the reason the pair is here: a palette's red has to carry polarity against a
 * surface that is sometimes paper and sometimes near-black, and seeing it next to the gain
 * before choosing is worth more than any label around it.
 */
const PREVIEW_TOTAL = 184_320;
const PREVIEW_GAIN = 7.4;
const PREVIEW_LOSS = -1.8;

/**
 * A palette, drawn small: a figure and its two variations, the curve under them, and the
 * allocation strip below.
 *
 * No labels: this is a swatch, not a card. Everything in it is there because a colour needs
 * somewhere to land, ink for the figure, the positive and negative tokens for the pair,
 * the brand accent for the curve, four asset hues for the strip.
 *
 * The curve is `--brand`, the token `NetWorthChartCard` draws its own curve with, since
 * this box is that card in miniature. Not an asset-class hue, which the headline card never
 * draws and which sinks under 3:1 against its own surface on several palettes;
 * `skinPreviewContrast.test.ts` measures that against the stylesheet.
 *
 * Every colour comes from `index.css`, none from this file. The box carries `data-skin`
 * and the reader's own `data-theme`, so the palette's block for the appearance they are
 * actually in applies to it: showing the light variant to a reader in dark means boxes
 * that match nothing they will go on to see. The theme comes from the provider rather than
 * from the DOM, so flipping the appearance repaints the preview in the same render.
 *
 * Decorative, and marked so: the `select` next to it is the control, and a screen reader
 * has nothing to gain from a drawing of colours it cannot convey.
 */
function SkinPreview() {
  const { skin, theme, vision } = useTheme();
  // Two previews on one page would otherwise share a gradient id, and the second would
  // paint with the first one's colours.
  const gradient = useId();

  return (
    <div
      aria-hidden="true"
      data-skin={skin}
      data-theme={theme}
      // The skin's own block would otherwise repaint its strip in the theme's hues.
      data-vision={vision === 'theme' ? undefined : vision}
      data-testid="skin-preview"
      className="flex h-[58px] w-[104px] shrink-0 flex-col overflow-hidden rounded-[6px] border border-line bg-surface"
    >
      {/* `nowrap` on all three: the percent sign is separated by an ordinary space in
          both locales, so 104px will break "+7,4 %" across two lines given the chance,
          and a swatch two lines tall stops being a swatch. */}
      <div className="flex items-baseline justify-between gap-[2px] whitespace-nowrap px-[4px] pt-[3px] text-[8px] leading-tight">
        {/* The one place the phone type floor is refused: this is not text to read but a
            drawing of the app at 104 by 58px, and at 12px the total alone runs the row
            past the box. Raising it would mean redrawing the swatch. */}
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

/**
 * The wealth families in the ring's order, as the document paints them now: no attributes of
 * its own, so it inherits the reader's skin, appearance and colour vision. Decorative, like
 * the palette preview.
 */
function VisionPreview() {
  return (
    <div
      aria-hidden="true"
      data-testid="vision-preview"
      className="flex h-3 w-[104px] shrink-0 overflow-hidden rounded-[3px]"
    >
      {Object.keys(POCKET_OF).map((key) => (
        <span key={key} className="flex-1" style={{ background: familyHue(key) }} />
      ))}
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
  /** The line under the label, for a row whose control does not say it all. */
  help?: string;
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
        {help && <p className="text-xs text-ink-faint">{help}</p>}
      </div>
      {children}
    </div>
  );
}
