import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { CodeField, TextField } from '../../components/ui';

/** What GET /auth/2fa/status answers. Only the flag is read here. */
interface TotpStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
}

export interface SecondFactorState {
  /** Whether this account carries a second factor at all. */
  enabled: boolean;
  /** Enough has been typed to send: always true for an account without 2FA. */
  ready: boolean;
  /** What to put in the request body beside the password. */
  proof: { code?: string; recoveryCode?: string };
  /** Empty the fields, for when the dialog closes. */
  reset: () => void;
  mode: 'app' | 'recovery';
  setMode: (mode: 'app' | 'recovery') => void;
  code: string;
  setCode: (code: string) => void;
  recovery: string;
  setRecovery: (code: string) => void;
}

/**
 * Whether this account carries a second factor at all.
 *
 * Its own hook because the danger zone needs the answer with nothing open: a row that will
 * ask for a code says so on the row, before it is clicked, and a row that will not must
 * not promise one.
 *
 * The query key is SecurityTab's, deliberately: the tab that turns the second factor on
 * and the confirmations that ask for it must never disagree about whether it is on.
 *
 * `ask` is a hard no and not just a query that does not run. Another component on the page
 * may already have filled that cache, and a confirmation that declared no second factor
 * would then find `true` sitting there and demand a code it never announced.
 */
export function useTotpEnabled(ask = true): boolean {
  const status = useQuery({
    queryKey: qk.totpStatus(),
    queryFn: () => api.get<TotpStatus>('/auth/2fa/status'),
    enabled: ask,
  });
  // Unanswered counts as off, so a slow or failed status call never bars a reader from
  // their own data. The server is the one that decides: it re-reads `totpEnabled` and
  // refuses an empty proof, so being wrong here costs a refusal and never a bypass.
  return ask && (status.data?.enabled ?? false);
}

/**
 * The state behind the code an irreversible action asks for.
 *
 * `enabled` is asked of the server rather than assumed, and it decides everything: an
 * account without a second factor is asked for nothing, sends nothing, and meets exactly
 * the password it would meet without one. That is not a nicety. A self-hosted instance
 * often holds one person who never turned 2FA on, and making them unable to erase their
 * own data would be a defect dressed as a precaution.
 *
 * `needed` is the caller saying whether its own gesture asks for a code at all. The danger
 * zone drives four confirmations through one component and only two of them do, so this is
 * how the lighter two ask for nothing and send nothing.
 */
export function useSecondFactor(needed = true): SecondFactorState {
  const enabled = useTotpEnabled(needed);
  const [mode, setMode] = useState<'app' | 'recovery'>('app');
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState('');
  const typed = mode === 'app' ? code : recovery.trim();

  return {
    enabled,
    ready: !enabled || typed.length > 0,
    proof: !enabled
      ? {}
      : mode === 'app'
        ? { code }
        : // Trimmed here rather than server-side, the way the sign-in screen sends it: a
          // code copied out of a printed list arrives with a space on one end often
          // enough to matter.
          { recoveryCode: recovery.trim() },
    reset: () => {
      setMode('app');
      setCode('');
      setRecovery('');
    },
    mode,
    setMode,
    code,
    setCode,
    recovery,
    setRecovery,
  };
}

/**
 * The code field inside a confirmation, beside the password rather than after it.
 *
 * One step and not two, and that is the decision: an extra screen between the password
 * and the deed gets clicked through without being read, whereas one more field in the box
 * where somebody is already weighing the thing gets read. It renders nothing at all for an
 * account without a second factor.
 *
 * `CodeField` and not an input of its own: that component owns the normalising, strip
 * before slice, so a code pasted as "123 456" arrives whole. Rebuilding it here would
 * rebuild that bug.
 */
export function SecondFactorFields({ id, state }: { id: string; state: SecondFactorState }) {
  const { t } = useTranslation('settings');
  if (!state.enabled) return null;

  return (
    <div className="mt-3">
      {/* The dialog around this says "confirm with your password", which stopped being
          the whole truth the moment this field appeared. Said here rather than by
          rewriting that sentence, because it is only true for the accounts that see
          this block at all. */}
      <p className="mb-2 text-sm text-ink-soft">{t('secondFactor.why')}</p>
      {state.mode === 'app' ? (
        <CodeField
          id={`${id}-2fa-code`}
          label={t('secondFactor.codeLabel')}
          value={state.code}
          onChange={state.setCode}
          placeholder="000000"
        />
      ) : (
        <TextField
          id={`${id}-2fa-recovery`}
          label={t('secondFactor.recoveryLabel')}
          // No `name`: Firefox keys its form history on it and would offer a dropdown of
          // codes that are spent by definition. The sign-in screen leaves it off too.
          autoComplete="one-time-code"
          spellCheck={false}
          placeholder="xxxx-xxxx"
          value={state.recovery}
          onChange={(e) => state.setRecovery(e.target.value)}
        />
      )}
      {/* The way out for a reader whose phone is gone, offered here rather than left to
          be discovered: without it, losing the authenticator would mean losing the
          ability to delete one's own account. */}
      <button
        type="button"
        className="mt-2 text-sm text-ink-soft underline hover:text-ink"
        onClick={() => state.setMode(state.mode === 'app' ? 'recovery' : 'app')}
      >
        {state.mode === 'app' ? t('secondFactor.useRecovery') : t('secondFactor.useApp')}
      </button>
    </div>
  );
}
