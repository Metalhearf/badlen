import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../auth/AuthProvider';
import { Button, Card, Refusal, TextField } from '../../components/ui';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { DemoLock } from '../../components/DemoLock';
import { SecondFactorFields, useSecondFactor } from './SecondFactor';
import { PasswordRule } from '../../components/PasswordRule';
import { PASSWORD_MIN_LENGTH, passwordLength } from '@badlen/shared';

export function PasswordCard() {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  /** The last refusal, and the box it is about: 401 is the current password, 400 the new one. */
  const [err, setErr] = useState<{ on: 'current' | 'new' | null; text: string } | null>(null);
  const [form, refused] = useRefusalFocus();
  const factor = useSecondFactor();

  const mut = useMutation({
    mutationFn: () =>
      api.post('/auth/password', { currentPassword: current, newPassword: next, ...factor.proof }),
    onSuccess: () => {
      setErr(null);
      setCurrent('');
      setNext('');
      setConfirm('');
      factor.reset();
      setMsg(t('password.changed'));
    },
    onError: (e) => {
      setMsg(null);
      const status = e instanceof ApiError ? e.status : 0;
      setErr({
        on: status === 401 ? 'current' : status === 400 ? 'new' : null,
        text: e instanceof ApiError ? e.message : t('common:actionError'),
      });
      refused();
    },
  });

  const mismatch = confirm.length > 0 && next !== confirm;
  const errOn = (box: 'current' | 'new') => (err?.on === box ? err.text : undefined);

  function submit() {
    setMsg(null);
    // `passwordLength` and not `.length`: the server counts code points, and `minLength`
    // counting UTF-16 units lets a password of emoji four short of the minimum through.
    if (passwordLength(next) < PASSWORD_MIN_LENGTH) {
      setErr({ on: 'new', text: t('password.tooShort', { min: PASSWORD_MIN_LENGTH }) });
      return refused();
    }
    setErr(null);
    if (mismatch || !factor.ready) return refused();
    mut.mutate();
  }

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('password.title')}</h2>
      <DemoLock>
        <form
          ref={form}
          onSubmit={(e) => {
            e.preventDefault();
            if (!mut.isPending) submit();
          }}
        >
          <div className="grid grid-cols-3 gap-4 max-sm:grid-cols-1">
            <TextField
              id="pw-cur"
              label={t('password.current')}
              type="password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoComplete="current-password"
              required
              error={errOn('current')}
            />
            <TextField
              id="pw-new"
              label={t('password.new')}
              type="password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              minLength={PASSWORD_MIN_LENGTH}
              aria-describedby="pw-rule"
              autoComplete="new-password"
              required
              error={errOn('new')}
            />
            <TextField
              id="pw-cfm"
              label={t('password.confirm')}
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              minLength={PASSWORD_MIN_LENGTH}
              autoComplete="new-password"
              required
              error={mismatch ? t('password.mismatch') : undefined}
            />
          </div>
          {/* Under the row rather than under the middle field: at one column the three
          boxes stack, and a rule sitting between "new" and "confirm" would read as
          belonging to whichever one the eye landed on. */}
          <PasswordRule id="pw-rule" password={next} owner={user ?? undefined} />
          <SecondFactorFields id="pw" state={factor} why={t('password.secondFactorWhy')} />
          <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
            {msg && (
              <span role="status" className="text-sm text-positive">
                {msg}
              </span>
            )}
            {err && !err.on && <Refusal>{err.text}</Refusal>}
            <Button type="submit" busy={mut.isPending}>
              {t('password.submit')}
            </Button>
          </div>
        </form>
      </DemoLock>
    </Card>
  );
}
