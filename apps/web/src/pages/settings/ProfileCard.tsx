import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { AVATAR_COLORS, AVATAR_ICONS } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../auth/AuthProvider';
import { Button, Card, Refusal, TextField } from '../../components/ui';
import { useRefusalFocus } from '../../lib/useRefusalFocus';
import { DemoLock } from '../../components/DemoLock';
import { SecondFactorFields, useSecondFactor } from './SecondFactor';
import { Avatar, AVATAR_GLYPHS } from '../../components/Avatar';

const CELL =
  'grid h-10 w-10 cursor-pointer place-items-center rounded-full transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand';
const SWATCH_INK = {
  brand: 'bg-brand',
  positive: 'bg-positive',
  negative: 'bg-negative',
  gold: 'bg-gold',
  crypto: 'bg-[var(--c-crypto)]',
  'real-estate': 'bg-[var(--c-real-estate)]',
  collectible: 'bg-[var(--c-collectible)]',
  livret: 'bg-[var(--c-livret)]',
} as const;

const offered = <T extends string>(list: readonly T[], value?: string | null): T | null =>
  list.find((item) => item === value) ?? null;

export function ProfileCard() {
  const { t } = useTranslation('settings');
  const { user, refresh } = useAuth();
  const [username, setUsername] = useState(user?.username ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  // A value this build no longer offers reads as the default, and is only replaced on a pick.
  const savedIcon = offered(AVATAR_ICONS, user?.avatarIcon);
  const savedColor = offered(AVATAR_COLORS, user?.avatarColor);
  const [icon, setIcon] = useState(savedIcon);
  const [color, setColor] = useState(savedColor);
  const [password, setPassword] = useState('');
  const [outcome, setOutcome] = useState<
    null | { kind: 'saved' } | { kind: 'confirmSent'; email: string } | { kind: 'pendingCancelled' }
  >(null);
  const [err, setErr] = useState<string | null>(null);
  const [form, refused] = useRefusalFocus();
  // The address a reset link goes to: changing it asks what changing the password asks.
  const emailChanged = email !== user?.email;
  const factor = useSecondFactor(emailChanged);

  const mut = useMutation({
    mutationFn: () =>
      api.patch<{ email: string; pendingEmail: string | null }>('/auth/me', {
        username,
        email,
        ...(avatarChanged ? { avatarIcon: icon, avatarColor: color } : {}),
        ...(emailChanged ? { currentPassword: password, ...factor.proof } : {}),
      }),
    onSuccess: async (saved) => {
      setErr(null);
      await refresh();
      if (emailChanged) {
        // The account keeps its old address until the new one opens the link.
        setEmail(saved.email);
        setPassword('');
        factor.reset();
      }
      setOutcome(
        emailChanged && saved.pendingEmail
          ? { kind: 'confirmSent', email: saved.pendingEmail }
          : { kind: 'saved' },
      );
    },
    onError: (e) => {
      setOutcome(null);
      setErr(e instanceof ApiError ? e.message : t('common:actionError'));
      refused();
    },
  });

  const cancel = useMutation({
    mutationFn: () => api.del('/auth/me/pending-email'),
    onSuccess: async () => {
      setErr(null);
      await refresh();
      setOutcome({ kind: 'pendingCancelled' });
    },
    onError: (e) => {
      setErr(e instanceof ApiError ? e.message : t('common:actionError'));
    },
  });

  const avatarChanged = icon !== savedIcon || color !== savedColor;
  const dirty = username !== user?.username || emailChanged || avatarChanged;
  const displayName = [user?.firstName, user?.lastName].filter(Boolean).join(' ') || username;
  const ready = dirty && (!emailChanged || (password.length > 0 && factor.ready));
  const msg =
    outcome?.kind === 'confirmSent'
      ? t('profile.confirmSent', { email: outcome.email })
      : outcome && t(`profile.${outcome.kind}`);

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('profile.title')}</h2>
      {/* The heading and the identity stay outside the veils: `inert` takes its subtree out
          of the accessibility tree along with the tab order. */}
      <form
        ref={form}
        onChange={() => setOutcome(null)}
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !mut.isPending) mut.mutate();
        }}
      >
        <div className="mb-5 flex items-center gap-4">
          <Avatar name={displayName} icon={icon} color={color} className="h-16 w-16 text-2xl" />
          <div className="min-w-0">
            <p className="truncate font-display text-lg tracking-tight">{displayName}</p>
            <p className="truncate text-sm text-ink-soft">{user?.email}</p>
          </div>
        </div>
        {/* Local: the choice is stored in the demonstration's own tab and leaves nothing. */}
        <div className="mb-5 border-t border-line pt-5">
          <DemoLock local>
            <div className="flex min-w-0 flex-col gap-4">
              <fieldset>
                <legend className="mb-1.5 text-xs font-medium uppercase tracking-wider text-ink-faint">
                  {t('profile.avatar.icon')}
                </legend>
                <div className="flex flex-wrap gap-1.5">
                  {[null, ...AVATAR_ICONS].map((name) => {
                    const Glyph = name && AVATAR_GLYPHS[name];
                    const label = name
                      ? t(`profile.avatar.icons.${name}`)
                      : t('profile.avatar.initial');
                    return (
                      <label
                        key={name ?? 'initial'}
                        title={label}
                        className={clsx(
                          CELL,
                          icon === name
                            ? 'bg-brand-soft text-brand shadow-[inset_0_0_0_2px_var(--brand)]'
                            : 'text-ink-soft shadow-[inset_0_0_0_1px_var(--line)] hover:bg-surface-2',
                        )}
                      >
                        <input
                          type="radio"
                          name="avatar-icon"
                          className="sr-only"
                          checked={icon === name}
                          onChange={() => setIcon(name)}
                          aria-label={label}
                        />
                        {Glyph ? (
                          <Glyph aria-hidden="true" size={18} />
                        ) : (
                          <span aria-hidden="true" className="text-sm font-semibold">
                            {(user?.firstName || username || '?').charAt(0).toUpperCase()}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-1.5 text-xs font-medium uppercase tracking-wider text-ink-faint">
                  {t('profile.avatar.color')}
                </legend>
                <div className="flex flex-wrap gap-1.5">
                  {AVATAR_COLORS.map((name) => (
                    <label
                      key={name}
                      title={t(`profile.avatar.colors.${name}`)}
                      className={clsx(
                        CELL,
                        (color ?? 'brand') === name
                          ? 'shadow-[inset_0_0_0_2px_var(--ink)]'
                          : 'hover:bg-surface-2',
                      )}
                    >
                      <input
                        type="radio"
                        name="avatar-color"
                        className="sr-only"
                        checked={(color ?? 'brand') === name}
                        onChange={() => setColor(name)}
                        aria-label={t(`profile.avatar.colors.${name}`)}
                      />
                      <span
                        aria-hidden="true"
                        className={clsx('h-6 w-6 rounded-full', SWATCH_INK[name])}
                      />
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          </DemoLock>
        </div>
        <div className="border-t border-line pt-5">
          <DemoLock>
            <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
              <TextField
                id="p-username"
                label={t('profile.username')}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                spellCheck={false}
                autoCapitalize="none"
                autoComplete="username"
              />
              <TextField
                id="p-email"
                label={t('profile.email')}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                spellCheck={false}
                autoComplete="email"
              />
            </div>
            {/* The sentence just said where the link went; the notice would say it twice. */}
            {user?.pendingEmail && !emailChanged && outcome?.kind !== 'confirmSent' && (
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                <p className="text-sm text-ink-soft">
                  {t('profile.pending', { email: user.pendingEmail })}
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  busy={cancel.isPending}
                  onClick={() => cancel.mutate()}
                >
                  {t('profile.pendingCancel')}
                </Button>
              </div>
            )}
            {/* Every field of the confirmation in the box being weighed, the way the danger
              zone asks: drawn only once the address actually differs. */}
            {emailChanged && (
              <div className="mt-4 rounded-[var(--radius-sm)] border border-line bg-surface-2 p-4">
                <p className="text-sm text-ink-soft">{t('profile.emailWhy')}</p>
                <div className="mt-3 max-w-sm">
                  <TextField
                    id="p-current-password"
                    type="password"
                    label={t('profile.currentPassword')}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                  />
                </div>
                <SecondFactorFields
                  id="p-email"
                  state={factor}
                  why={t('profile.emailSecondFactor')}
                />
              </div>
            )}
          </DemoLock>
        </div>
        {/* The action sits at the right edge of the card, and whatever the card has to
          say about it stays to its left, in reading order: the answer is met on the way
          to the button rather than past it. */}
        <div className="mt-4">
          <DemoLock local>
            <div className="flex flex-wrap items-center justify-end gap-3">
              {msg && (
                <span role="status" className="text-sm text-positive">
                  {msg}
                </span>
              )}
              {err && <Refusal>{err}</Refusal>}
              <Button type="submit" disabled={!ready} busy={mut.isPending}>
                {t('profile.save')}
              </Button>
            </div>
          </DemoLock>
        </div>
      </form>
    </Card>
  );
}
