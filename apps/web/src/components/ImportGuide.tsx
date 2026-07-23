import { useTranslation } from 'react-i18next';
import { Button } from './ui';
import { downloadBlob } from '../lib/download';

// A ready-to-import example matching the deterministic CSV parser (auto-detected
// delimiter; date, amount signed, label, optional fee/tax).
const CSV_TEMPLATE = `date;montant;libellé;frais;impôt
2026-01-05;2500.00;Salaire janvier;;
2026-01-06;-950.00;Loyer;;
2026-01-12;-42.90;Courses supermarché;;
2026-01-20;-11.99;Abonnement;;
`;

interface Source {
  name: string;
  steps: string;
}

/** Modal explaining how to get data out of banks/brokers and into the canonical CSV. */
export function ImportGuide({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation('import');
  if (!open) return null;
  const sources = (t('sources', { returnObjects: true }) as Source[]) ?? [];

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="font-display text-lg tracking-tight">{t('title')}</h3>
        <p className="mt-1 text-sm text-ink-soft">{t('intro')}</p>

        <div className="mt-5">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
            {t('csvTitle')}
          </h4>
          <p className="mt-2 text-sm text-ink-soft">{t('csvBody')}</p>
          <ul className="mt-2 flex list-disc flex-col gap-1 pl-4 text-xs text-ink-faint">
            <li>{t('colDate')}</li>
            <li>{t('colAmount')}</li>
            <li>{t('colLabel')}</li>
            <li>{t('colOptional')}</li>
          </ul>
          <Button
            variant="outline"
            className="mt-3"
            onClick={() =>
              downloadBlob('modele-import-badlen.csv', CSV_TEMPLATE, 'text/csv;charset=utf-8')
            }
          >
            {t('download')}
          </Button>
        </div>

        <div className="mt-6">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
            {t('sourcesTitle')}
          </h4>
          <div className="mt-2 flex flex-col divide-y divide-line">
            {sources.map((s, i) => (
              <div key={i} className="py-2.5">
                <p className="text-sm font-medium">{s.name}</p>
                <p className="mt-0.5 text-xs text-ink-soft">{s.steps}</p>
              </div>
            ))}
          </div>
        </div>

        <p className="mt-5 text-xs text-ink-faint">{t('privacy')}</p>
        <div className="mt-4 flex justify-end">
          <Button onClick={onClose}>{t('close')}</Button>
        </div>
      </div>
    </div>
  );
}
