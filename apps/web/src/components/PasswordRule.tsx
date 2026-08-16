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
 * The three screens where a password is chosen said nothing at all: sign-up drew a box
 * labelled "Mot de passe", the reset form the same, and the settings card put "(10 car.
 * min)" in its label — a figure typed into a translation string, already wrong, and the
 * only one of the three that said anything. A reader learned the rule by breaking it,
 * which on the settings card meant watching a button stay grey with no explanation
 * anywhere on screen.
 *
 * NIST SP 800-63B-4 makes the guidance itself normative — "Verifiers SHALL offer
 * guidance to the subscriber to help the subscriber choose a strong password" — and
 * attaches it to the moment a password is turned down. Showing it before rather than
 * after is this application's choice and not a quotation: a rule a reader meets only by
 * breaking it is a rule they meet while typing something they have already committed to
 * memory.
 *
 * It states the ceiling as well as the floor, because a reader pasting a long generated
 * password is entitled to know where it will be cut off — and it will be refused, never
 * silently trimmed, which is why the field carries no `maxLength` attribute: that one
 * truncates the paste on the way in and says nothing.
 *
 * It says nothing else. Until 2026-08-17 it also named the four things the strength check
 * scored a password against and recommended a method for choosing one — "quatre mots sans
 * rapport entre eux font l'affaire" — and the maintainer cut both that day: a method is
 * advice, and advice belongs somewhere other than the middle of a form somebody is trying
 * to get through. What is left is the two bounds and the absence of a composition rule,
 * which is the whole of what the server will actually refuse a password for.
 *
 * The figures are the shared constants, interpolated, so this sentence cannot be the
 * copy that drifts. It carries an `id` so the field can point at it with
 * `aria-describedby` and a screen reader reads the rule as part of the field rather
 * than as loose text after it.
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
        // A remark, not a refusal, and the sentence says so in its last four words. The
        // form does not read this: the button stays lit, the server accepts the password,
        // and the reader decides. That is the whole of the maintainer's 2026-08-17 position
        // on the four things this used to be a wall for — their username, their name, the
        // product and the year: still bad, no longer his call.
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
