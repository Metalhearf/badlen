import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card } from '../../components/ui';
import { InfoDot } from '../../components/HoverCard';
import { formatNumber } from '../../lib/format';
import { useNarrowerThan } from '../../lib/useNarrowerThan';
import { MoneyText } from '../../lib/privacy';
import { formatThreshold, useMilestoneCaption, type Milestone } from './milestone';
import { legShare, MilestoneLadder, MilestoneStrip } from './MilestoneRail';
import { OwnMilestone } from './OwnMilestone';
import { WealthByAge } from './WealthByAge';

/**
 * The ladder: every rung the server sends, where the reader stands on it, and the one rung
 * the reader sets for themselves.
 *
 * The growth rate is set on the projection card above, where it redraws a curve. Here it
 * only dates the rungs that are still ahead, which is said beside the field itself.
 */
export function MilestonesCard({
  milestones,
  latestNet,
  loading,
  answered,
  ownMilestone,
  onOwnMilestoneChange,
}: {
  milestones: Milestone[];
  latestNet: number;
  loading: boolean;
  /** Whether the request has landed, which is what tells an empty ladder from a pending one. */
  answered: boolean;
  ownMilestone: string;
  onOwnMilestoneChange: (next: string) => void;
}) {
  const { t } = useTranslation('analytics');
  const caption = useMilestoneCaption();
  // The reader's own rung is asked for on demand rather than held open: a disclosure, so
  // `aria-expanded` and `aria-controls` say what the button in this card's header opens.
  const [ownOpen, setOwnOpen] = useState(false);
  const ownPanelId = useId();
  const ownTriggerRef = useRef<HTMLButtonElement>(null);

  /**
   * The least the horizontal strip below needs, in pixels, for the milestones it holds.
   *
   * Its floor is arithmetic and not a guess: a dot is `w-4`, and the rule between two of
   * them has to be wide enough that two neighbouring texts do not touch. The widest of the
   * three each milestone hangs off its dot is the caption saying what the rung stands
   * for, "devant la moitié des ménages", which measures about 128 px at `text-[10px]`,
   * so the rule is `w-28` and the dots sit 128 px apart. The two gutters are `px-16` for
   * the same measurement halved: the outermost caption overhangs its own dot by 64 px, and
   * at `px-10` the first one is drawn with its first two letters outside the scroller.
   * Ten milestones therefore ask for 1 296 px, which most windows of this app never give a
   * card: on the demonstration account the strip hid 900 px at 390px and was still hiding
   * some at 1440. The strip is kept where it fits and stands up where it does not, so a
   * reader with three milestones sees the same row they always saw.
   *
   * This is a floor and not the drawn width: the rules `grow`, so past this the strip
   * spreads into whatever the card gives it rather than stopping short of the right edge.
   *
   * Measured on the box the strip lives in and not on the card around it: that card
   * carries `p-5`, so its content has 40px less than it does.
   */
  const stripWidth = milestones.length * 128 + 16;
  const { ref: milestonesRef, narrow } = useNarrowerThan(stripWidth);

  const nextIdx = milestones.findIndex((m) => !m.reached);
  // The leg the reader is on: from the last rung behind them to the first one ahead.
  const nextRung = nextIdx >= 0 ? milestones[nextIdx] : undefined;
  const prevRung = nextIdx > 0 ? milestones[nextIdx - 1] : undefined;
  // Past the top of the ladder there is no leg at all. Said in one line rather than drawn
  // as a full rail, which would be a hundred percent of a path that does not exist.
  const allPassed = milestones.length > 0 && nextIdx === -1;
  const legDone = nextRung
    ? legShare(prevRung?.threshold ?? 0, nextRung.threshold, latestNet)
    : null;
  /**
   * The same share, when there is a piece of rail to paint it on.
   *
   * Below the first rung there is none, in either layout: the row draws a rule only
   * between two dots, and standing up the `flex-1` above the first dot is the spacing that
   * ends the rail rather than a leg with a rung at each end. Drawing one there would put a
   * rung at zero that the ladder does not have, and on the scale the rail is drawn on (see
   * `legShare`) zero is infinitely far away, so whatever share it painted would be
   * invented. The reader below 4 600 euros gets the figure in words above the rail
   * instead, and the first dot is already the one marked as next.
   */
  const railShare = prevRung ? legDone : null;

  /**
   * Where the reader stands in the distribution: the highest rung their net worth is at or
   * above that speaks for a share of it. A rung they set themselves says nothing about the
   * country, so it is skipped here even when it is the last one behind them.
   *
   * Read off today's figure and not off `reached`, which is a fact about the past: the
   * server marks a rung reached at the first month the history ever touched it and never
   * unmarks it, so a reader whose net worth has since fallen back below would be told, in
   * the present tense, that they stand ahead of half the country while they no longer do. The
   * check under each dot is the right place for "you crossed this in June 2025"; this
   * sentence says where they are now, so it has to ask today's figure.
   */
  const standing = [...milestones]
    .reverse()
    .flatMap((m) => (m.threshold <= latestNet && m.share !== null ? [m.share] : []))[0];

  const own = milestones.find((m) => m.custom);
  // Progress towards their own rung, capped: a rung already behind them is said in words
  // below rather than drawn as a bar past its own end.
  const ownPassed = own !== undefined && own.threshold <= latestNet;
  const ownProgress =
    own !== undefined && own.threshold > 0 ? Math.min(latestNet / own.threshold, 1) : 0;

  if (!loading && latestNet <= 0) return null;

  return (
    <Card className="animate-rise overflow-hidden">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        {/* The mark is beside the heading and not inside it. Inside, its name is part
            of the heading's own: a screen reader announcing the section would have
            read four paragraphs of method as the title of the card. */}
        <div className="flex items-center gap-1.5">
          <h2 className="font-display text-lg tracking-tight">{t('projections.milestones')}</h2>
          {/* Three paragraphs of method, all true and all read once: how an unreached rung
              is dated, where the distribution comes from, and why a household's wealth is
              not a reader's. At the foot of the card they take its room; behind the mark
              they cost none and stay one keystroke away. */}
          <InfoDot
            title={t('projections.milestones')}
            text={[
              t('projections.note'),
              t('projections.leg.method'),
              t('projections.scale.source'),
              t('projections.scale.caveat'),
            ].join('\n\n')}
          />
        </div>
        {/* The way in to the reader's own rung, now the only control this header carries.
            A permanent field, a label and a sentence of help held that place for a gesture
            most readers make once or never; a named button holds it for the width of its
            own words, and says what it will open. When a rung is already set the button
            carries the figure, so nobody has to remember where they typed it to change it.
            It keeps the right edge the growth field used to share with it, and the header
            still wraps: on a narrow card the heading takes one line and the button the
            next, which is what it did beside the field. */}
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={ownOpen}
          aria-controls={ownOpen ? ownPanelId : undefined}
          ref={ownTriggerRef}
          onClick={() => setOwnOpen((it) => !it)}
        >
          {ownMilestone === '' ? (
            t('projections.own.add')
          ) : (
            <MoneyText>
              {t('projections.own.edit', { amount: formatThreshold(Number(ownMilestone)) })}
            </MoneyText>
          )}
        </Button>
      </div>

      {ownOpen && (
        <OwnMilestone
          id={ownPanelId}
          stored={ownMilestone}
          onChange={onOwnMilestoneChange}
          onClose={() => {
            setOwnOpen(false);
            ownTriggerRef.current?.focus();
          }}
          passed={ownPassed}
          progress={ownProgress}
        />
      )}

      {/* Where they stand and how far the next rung is, in two clauses above a ladder
          that otherwise only shows figures. The standing clause only when a rung with a
          share is behind them: told they are ahead of nobody, a reader starting out
          learns nothing they wanted to know. The share of the leg always, because it is
          the one figure the colour below cannot spell out on its own. */}
      {/* Standing up, the ladder is 26rem wide and the card often three times that: the
          sentence and the by-age table go beside it rather than under, where they left
          a column of empty card down its right. Measured on the whole box, never the
          ladder's column, or the strip could not come back once the card widens. */}
      <div
        ref={milestonesRef}
        className={
          narrow
            ? '@container grid items-start gap-x-10 @2xl:grid-cols-[26rem_minmax(0,1fr)]'
            : 'flex flex-col'
        }
      >
        {/* One box beside the ladder; anywhere else it dissolves, and the rail slots between its two children. */}
        <div
          className={narrow ? '@2xl:col-start-2 @2xl:row-start-1 @max-2xl:contents' : 'contents'}
        >
          {(standing !== undefined || legDone !== null || allPassed) && (
            <p className="mb-4 text-sm text-ink-soft">
              <MoneyText>
                {standing !== undefined &&
                  (standing === 50
                    ? t('projections.scale.standingHalf')
                    : t('projections.scale.standing', { share: formatNumber(standing) }))}{' '}
                {nextRung && legDone !== null
                  ? t('projections.leg.toNext', {
                      pct: formatNumber(legDone * 100),
                      amount: formatThreshold(nextRung.threshold),
                    })
                  : allPassed
                    ? t('projections.leg.allPassed')
                    : null}
              </MoneyText>
            </p>
          )}

          <WealthByAge className="order-last" />
        </div>

        <div className="@2xl:col-start-1 @2xl:row-start-1">
          {loading && !answered ? (
            <p className="py-8 text-sm text-ink-faint">{t('projections.loading')}</p>
          ) : milestones.length === 0 ? (
            <p className="py-8 text-ink-soft">{t('projections.empty')}</p>
          ) : narrow ? (
            <MilestoneLadder
              milestones={milestones}
              nextIdx={nextIdx}
              railShare={railShare}
              caption={caption}
              label={t('projections.milestones')}
            />
          ) : (
            <MilestoneStrip
              milestones={milestones}
              nextIdx={nextIdx}
              railShare={railShare}
              caption={caption}
            />
          )}
        </div>
      </div>
    </Card>
  );
}
