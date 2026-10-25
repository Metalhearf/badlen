import { useTranslation } from 'react-i18next';
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  passwordEchoes,
  type PasswordOwner,
} from '@badlen/shared';

/**
 * What the password has to be, said under the field before anything is typed (NIST
 * SP 800-63B-4 asks for the guidance at refusal; before is this app's choice). The ceiling
 * too: a long password is refused, never trimmed, which is why the field has no
 * `maxLength`. Nothing else: no method, no list of what the strength check scores. The
 * figures are the shared constants; `id` is for the field's `aria-describedby`.
 */
export function PasswordRule({
  id,
  password = '',
  owner,
}: {
  id: string;
  /** What is in the field right now, so the note below can look at it. Optional. */
  password?: string;
  /** Who is choosing, where the screen knows. The reset form does not, and passes none. */
  owner?: PasswordOwner;
}) {
  const { t } = useTranslation('common');
  // The longest one only; two notes would read as two problems.
  const echo = passwordEchoes(password, owner)[0];
  return (
    <div id={id}>
      <p className="mt-1.5 text-xs leading-relaxed text-ink-faint">
        {t('password.rule', { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH })}
      </p>
      {echo && (
        // A remark, not a refusal: the server accepts the password. Polite `aria-live`:
        // it appears while a screen reader user is typing in the field.
        <p className="mt-1.5 text-xs leading-relaxed text-ink-soft" aria-live="polite">
          {t('password.echo', { fragment: echo })}
        </p>
      )}
    </div>
  );
}
