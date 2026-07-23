import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { Card, CardSkeleton } from './ui';
import { ASSET_CLASS_COLOR, ASSET_CLASS_LABEL } from '../lib/assetClasses';
import { deriveProfile, riskBand, STATUS_COLOR, type ProfileData } from '../lib/profile';
import type { AssetClass } from '@badlen/shared';

/** Full investor-profile cards (risk, emergency fund, debt ratio) for Synthese.
 * The editable questionnaire lives in Reglages > Profil; a contextual link points
 * there when the situation is not filled in. */
export function ProfileCards() {
  const { t } = useTranslation('profile');
  const { data } = useQuery({ queryKey: ['profile'], queryFn: () => api.get<ProfileData>('/profile') });

  if (!data) {
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <CardSkeleton lines={2} />
        <CardSkeleton lines={2} />
        <CardSkeleton lines={2} />
      </div>
    );
  }

  const band = riskBand(data.risk.score);
  const d = deriveProfile(data, data.situation ?? {});
  const hasDebt = data.loanMonthly > 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-lg tracking-tight">{t('title')}</h3>
        <Link to="/reglages" className="text-sm text-ink-faint hover:text-ink">
          {t('summary.edit')}
        </Link>
      </div>
      {!d.complete && (
        <p className="text-sm text-ink-soft">
          {t('summary.hintPre')}
          <Link to="/reglages" className="font-medium text-brand hover:underline">
            {t('summary.hintLink')}
          </Link>
          {t('summary.hintPost')}
        </p>
      )}

      <div className={`grid grid-cols-1 items-stretch gap-4 ${hasDebt ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
        {/* Risk */}
        <Card className="flex flex-col">
          <div className="flex items-baseline justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{t('risk.title')}</h4>
          </div>
          <p className="mt-1 text-lg font-medium" style={{ color: band.color }}>
            {t(`risk.${band.key}`)} · {Math.round(data.risk.score)}/100
          </p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full" style={{ width: `${data.risk.score}%`, background: band.color }} />
          </div>
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
            {data.risk.byClass
              .filter((c) => c.pct >= 0.5)
              .map((c) => (
                <span key={c.assetClass} className="flex items-center gap-1.5 text-xs text-ink-soft">
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ background: ASSET_CLASS_COLOR[c.assetClass as AssetClass] ?? 'var(--c-other)' }}
                  />
                  {ASSET_CLASS_LABEL[c.assetClass as AssetClass] ?? c.assetClass} {c.pct.toFixed(0)} %
                </span>
              ))}
          </div>
        </Card>

        {/* Emergency fund */}
        <Card className="flex flex-col">
          <div className="flex items-baseline justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{t('matelas.title')}</h4>
            {d.matelasStatus && (
              <span className="text-sm font-medium" style={{ color: STATUS_COLOR[d.matelasStatus] }}>
                {t(`matelas.${d.matelasStatus}`)}
              </span>
            )}
          </div>
          {d.covered === null ? (
            <p className="mt-1 text-sm text-ink-soft">{t('matelas.coveredUnknown')}</p>
          ) : (
            <>
              <p className="mt-1 font-display text-xl tabular-nums">
                {t('matelas.covered', { months: d.covered.toFixed(1) })}
              </p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${Math.min(100, (d.covered / d.targetMonths) * 100)}%`, background: STATUS_COLOR[d.matelasStatus!] }}
                />
              </div>
              <p className="mt-2 text-xs text-ink-faint">{t('matelas.target', { months: d.targetMonths })}</p>
            </>
          )}
        </Card>

        {/* Debt ratio */}
        {hasDebt && (
          <Card className="flex flex-col">
            <div className="flex items-baseline justify-between gap-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{t('debt.title')}</h4>
              {d.debtRatio !== null && (
                <span className="text-sm font-medium" style={{ color: d.debtRatio <= 35 ? 'var(--positive)' : 'var(--negative)' }}>
                  {d.debtRatio <= 35 ? t('debt.ok') : t('debt.high')}
                </span>
              )}
            </div>
            {d.debtRatio === null ? (
              <p className="mt-1 text-sm text-ink-soft">{t('debt.needIncome')}</p>
            ) : (
              <>
                <p className="mt-1 font-display text-xl tabular-nums">{t('debt.ratio', { ratio: d.debtRatio.toFixed(1) })}</p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.min(100, (d.debtRatio / 35) * 100)}%`, background: d.debtRatio <= 35 ? 'var(--positive)' : 'var(--negative)' }}
                  />
                </div>
                <p className="mt-2 text-xs text-ink-faint">{t('debt.ref')}</p>
              </>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
