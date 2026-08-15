import { useTranslation } from 'react-i18next';
import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from '@badlen/shared';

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
 * And it names what the strength check refuses, because that check is the one rule of the
 * policy a reader cannot guess from a length: somebody who has been told "fifteen
 * characters" and types their own name twice has obeyed the only rule they were given.
 * The sentence lists the four things `password-strength.ts` scores against by name.
 *
 * The figures are the shared constants, interpolated, so this sentence cannot be the
 * copy that drifts. It carries an `id` so the field can point at it with
 * `aria-describedby` and a screen reader reads the rule as part of the field rather
 * than as loose text after it.
 */
export function PasswordRule({ id }: { id: string }) {
  const { t } = useTranslation('common');
  return (
    <p id={id} className="mt-1.5 text-xs leading-relaxed text-ink-faint">
      {t('password.rule', { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH })}
    </p>
  );
}
