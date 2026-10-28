import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { AccountRow } from '../../lib/accounts';
import { Select } from '../ui';
import { IconPlus } from '../icons';

/** Target-account picker shared by the "add a line" forms. A line always lands
 * in an existing container, so the account comes first, before the line itself. */
export function TargetAccountField({
  id,
  accounts,
  value,
  onChange,
  error,
}: {
  id: string;
  accounts: AccountRow[];
  value: string;
  onChange: (v: string) => void;
  error?: string | null;
}) {
  const { t } = useTranslation('wealth');
  return (
    <label className="block" htmlFor={id}>
      <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
        {t('addLine.targetAccount')}
      </span>
      <Select
        fullWidth
        value={value}
        onChange={onChange}
        placeholder={t('common:field.choose')}
        error={error}
        ariaLabel={t('addLine.targetAccount')}
        options={accounts.map((a) => ({
          value: a.id,
          label: a.institution ? `${a.name} — ${a.institution}` : a.name,
        }))}
      />
    </label>
  );
}

/** Shown when no container of the right kind exists yet: a line has nowhere to
 * go, so we point at the account types that can hold it instead of dead-ending. */
export function NoTargetNotice({
  message,
  links,
}: {
  message: string;
  links: { to: string; label: string }[];
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink-soft">{message}</p>
      <div className="flex flex-wrap gap-2">
        {links.map((l) => (
          <Link
            key={l.to}
            to={l.to}
            className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] border px-3 py-2 text-sm font-medium text-ink-soft hover:bg-surface-2 hover:text-ink"
          >
            <IconPlus width={15} height={15} />
            {l.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
