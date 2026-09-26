import { useTranslation } from 'react-i18next';
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  passwordEchoes,
  type PasswordOwner,
} from '@badlen/shared';

/**
 * What the password has to be, said under the field and before anything is typed.
 *
 * NIST SP 800-63B-4 makes the guidance normative and attaches it to the moment a password
 * is turned down. Showing it before rather than after is this application's choice: a rule
 * a reader meets only by breaking it is one they meet while typing something they have
 * already committed to memory.
 *
 * It states the ceiling as well as the floor, because a long generated password will be
 * refused and never silently trimmed -- which is why the field carries no `maxLength`, an
 * attribute that truncates the paste on the way in and says nothing.
 *
 * It says nothing else: no method for choosing one, and no list of what the strength check
 * scores against. What is left is the two bounds and the absence of a composition rule,
 * which is the whole of what the server will refuse a password for.
 *
 * The figures are the shared constants, interpolated, so this sentence cannot be the copy
 * that drifts. The `id` is what lets the field point at it with `aria-describedby`.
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
  // The longest one only. Two notes about the same password would read as two problems,
  // and `passwordEchoes` already sorts by how much of the password each piece covers.
  const echo = passwordEchoes(password, owner)[0];
  return (
    <div id={id}>
      <p className="mt-1.5 text-xs leading-relaxed text-ink-faint">
        {t('password.rule', { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH })}
      </p>
      {echo && (
        // A remark, not a refusal: the button stays lit, the server accepts the password,
        // and the reader decides.
        //
        // `aria-live` because it appears mid-typing on a field a screen reader user is
        // already inside; polite, because it must not interrupt what they are saying.
        <p className="mt-1.5 text-xs leading-relaxed text-ink-soft" aria-live="polite">
          {t('password.echo', { fragment: echo })}
        </p>
      )}
    </div>
  );
}
