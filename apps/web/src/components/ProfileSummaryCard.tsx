import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { Card, CardSkeleton } from './ui';
import { deriveProfile, riskBand, STATUS_COLOR, type ProfileData } from '../lib/profile';

/** Compact investor-profile summary on Synthèse: risk + emergency fund, with a
 * CTA to complete the profile in Reglages when it is not filled in. */
export function ProfileSummaryCard() {
  const { t } = useTranslation('profile');
  const { data } = useQuery({ queryKey: ['profile'], queryFn: () => api.get<ProfileData>('/profile') });
  if (!data) return <CardSkeleton lines={2} />;

  const band = riskBand(data.risk.score);
  const d = deriveProfile(data, data.situation ?? {});

  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-lg tracking-tight">{t('title')}</h3>
        <Link
          to="/reglages"
          className={d.complete ? 'text-sm text-ink-faint hover:text-ink' : 'text-sm font-medium text-brand hover:underline'}
        >
          {d.complete ? t('summary.edit') : t('summary.cta')}
        </Link>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-6 max-md:grid-cols-1">
        {/* Risk */}
        <div>
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-medium uppercase tracking-wide text-ink-faint">{t('risk.title')}</span>
            <span className="text-sm font-medium" style={{ color: band.color }}>
              {t(`risk.${band.key}`)} · {Math.round(data.risk.score)}/100
            </span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full" style={{ width: `${data.risk.score}%`, background: band.color }} />
          </div>
        </div>

        {/* Emergency fund */}
        <div>
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-medium uppercase tracking-wide text-ink-faint">{t('matelas.title')}</span>
            {d.matelasStatus && (
              <span className="text-sm font-medium" style={{ color: STATUS_COLOR[d.matelasStatus] }}>
                {t(`matelas.${d.matelasStatus}`)}
              </span>
            )}
          </div>
          {d.covered === null ? (
            <p className="mt-2 text-sm text-ink-faint">{t('matelas.coveredUnknown')}</p>
          ) : (
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.min(100, (d.covered / d.targetMonths) * 100)}%`,
                  background: STATUS_COLOR[d.matelasStatus!],
                }}
              />
            </div>
          )}
          {d.covered !== null && (
            <p className="mt-1.5 text-xs text-ink-faint">
              {t('matelas.covered', { months: d.covered.toFixed(1) })} · {t('matelas.target', { months: d.targetMonths })}
            </p>
          )}
        </div>
      </div>

      {!d.complete && <p className="mt-4 text-xs text-ink-faint">{t('summary.hint')}</p>}
    </Card>
  );
}
