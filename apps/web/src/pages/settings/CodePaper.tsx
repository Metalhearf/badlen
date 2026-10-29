import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/AuthProvider';
import { spellDate } from '../../lib/date';
import { Button } from '../../components/ui';
import { IconPrinter, IconScissors } from '../../components/icons';

/**
 * The opening code on screen, and the A4 slip it prints as. The code lives in this
 * component's props only: never in an address, a cache or storage, and gone once closed.
 */
export function CodePaper({
  code,
  relative,
  withExport,
  onClose,
}: {
  code: string;
  relative: string;
  withExport: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const holder =
    [user?.firstName, user?.lastName].filter(Boolean).join(' ') || (user?.username ?? '');
  const today = spellDate(new Date().toISOString());

  return (
    <div className="mt-4 rounded-[var(--radius-sm)] bg-surface-2 p-4">
      <p className="text-sm font-medium text-ink">{t('relay.codeOnce')}</p>
      <p className="tnum mt-2 font-mono text-xl tracking-wider break-all text-ink">{code}</p>
      <p className="mt-2 text-sm text-ink-soft">{t('relay.codeHandOver', { name: relative })}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <Button onClick={() => window.print()}>
          <IconPrinter size={16} aria-hidden />
          {t('relay.paperPrint')}
        </Button>
        <Button variant="outline" onClick={onClose}>
          {t('relay.codeKept')}
        </Button>
      </div>

      {createPortal(
        <div className="print-sheet hidden bg-white font-sans text-[#111] print:block">
          <p className="flex items-center gap-2 text-[9pt] text-[#444]">
            <IconScissors size={14} aria-hidden />
            {t('relay.slip.cut')}
          </p>
          <div className="mt-2 px-[10mm] py-[8mm]" style={{ border: '1.5px dashed #444' }}>
            <p className="text-[9pt] tracking-widest text-[#444] uppercase">
              {t('relay.slip.kind')}
            </p>
            <p className="mt-1 text-[18pt] font-semibold">
              {t('relay.slip.for', { name: relative })}
            </p>
            <p className="mt-1 text-[10pt] text-[#444]">
              {t('relay.slip.from', { name: holder, date: today })}
            </p>
            <p className="mt-3 text-[10.5pt] leading-snug">
              {t('relay.slip.what', { name: holder })}
            </p>

            <p
              className="my-[7mm] text-center text-[8pt] text-[#444]"
              style={{ borderTop: '1px dotted #444', lineHeight: 0 }}
            >
              <span className="bg-white px-2">{t('relay.slip.fold')}</span>
            </p>

            <p className="text-[9pt] tracking-widest text-[#444] uppercase">
              {t('relay.slip.code')}
            </p>
            <p className="mt-2 font-mono text-[24pt] font-semibold tracking-[0.12em] whitespace-nowrap">
              {code}
            </p>
            <p className="mt-1 text-[9pt] text-[#444]">{t('relay.slip.chars')}</p>
            <ol className="mt-4 list-decimal space-y-1.5 pl-[5mm] text-[10.5pt] leading-snug">
              <li>{t('relay.slip.pdf', { name: holder })}</li>
              <li>{t('relay.slip.online')}</li>
              {withExport && <li>{t('relay.slip.export')}</li>}
            </ol>
            <p className="mt-4 text-[10pt] leading-snug">{t('relay.slip.keep')}</p>
            <p className="mt-2 text-[9pt] text-[#444]">{t('relay.slip.void', { name: holder })}</p>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
