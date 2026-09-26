import { useTranslation } from 'react-i18next';
import { CodeField, TextField } from '../../components/ui';

/**
 * The second factor, once credentials have been accepted: the six digits an
 * authenticator app shows, or one of the recovery codes kept for the day it is gone.
 */
export function SecondFactorFields({
  useRecovery,
  code,
  recovery,
  onCode,
  onRecovery,
}: {
  useRecovery: boolean;
  code: string;
  recovery: string;
  onCode: (value: string) => void;
  onRecovery: (value: string) => void;
}) {
  const { t } = useTranslation('auth');
  if (!useRecovery)
    return (
      <CodeField
        id="code"
        label={t('field.code')}
        required
        autoFocus
        value={code}
        onChange={onCode}
      />
    );
  return (
    <TextField
      id="recovery-code"
      // No `name`, and none on the code field above: Firefox keys its form
      // history on it and offers a dropdown of codes that are spent by
      // definition. `autoComplete="one-time-code"` stays, being what lets a
      // phone offer the code.
      label={t('field.recoveryCode')}
      autoComplete="one-time-code"
      spellCheck={false}
      required
      autoFocus
      placeholder="xxxx-xxxx"
      value={recovery}
      onChange={(e) => onRecovery(e.target.value)}
    />
  );
}

/** The two ways out of the code step: the other kind of code, or the form it came from. */
export function SecondFactorLinks({
  useRecovery,
  onToggle,
  onBack,
}: {
  useRecovery: boolean;
  onToggle: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation('auth');
  return (
    <div className="mt-6 flex flex-col gap-3">
      <button
        type="button"
        onClick={onToggle}
        className="text-left text-sm text-ink-soft hover:text-ink"
      >
        <span className="text-brand">
          {useRecovery ? t('link.useTotp') : t('link.useRecovery')}
        </span>
      </button>
      <button
        type="button"
        onClick={onBack}
        className="text-left text-sm text-ink-soft hover:text-ink"
      >
        <span className="text-brand">{t('link.backToLogin')}</span>
      </button>
    </div>
  );
}
