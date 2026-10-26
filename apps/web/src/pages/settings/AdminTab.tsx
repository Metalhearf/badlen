import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { useAuth } from '../../auth/AuthProvider';
import { formatDate } from '../../lib/preferences';
import { useDialogFocus } from '../../lib/useDialogFocus';
import { Button, Card, DialogShell, Spinner, Switch } from '../../components/ui';
import { IconShieldCheck, IconShieldOff, IconTrash } from '../../components/icons';
import { SmtpCard, type SmtpStatus } from './SmtpCard';
import { QuotesCard } from './QuotesCard';

interface AdminUser {
  id: string;
  username: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  role: string;
  isDemo: boolean;
  totpEnabled: boolean;
  createdAt: string;
  lastSeenAt: string | null;
  sessions: number;
  apiKeys: number;
  accounts: number;
  transactions: number;
}

const ASK = {
  delete: {
    title: 'admin.deleteTitle',
    body: 'admin.deleteBody',
    confirm: 'admin.confirmDelete',
  },
  admin: {
    title: 'admin.makeAdminTitle',
    body: 'admin.makeAdminBody',
    confirm: 'admin.makeAdmin',
  },
  user: {
    title: 'admin.revokeAdminTitle',
    body: 'admin.revokeAdminBody',
    confirm: 'admin.revokeAdmin',
  },
} as const;

export function AdminTab() {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const qc = useQueryClient();
  // One confirmation for the row's two gestures: deleting the account, or moving its role.
  const [asked, setAsked] = useState<{ user: AdminUser; act: 'delete' | 'admin' | 'user' } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const ask = (user: AdminUser, act: 'delete' | 'admin' | 'user') => {
    setError(null);
    setAsked({ user, act });
  };
  const titleId = useId();
  const panel = useDialogFocus<HTMLDivElement>(() => setAsked(null));

  const { data: users } = useQuery({
    queryKey: qk.adminUsers(),
    queryFn: () => api.get<AdminUser[]>('/admin/users'),
  });
  const { data: settings } = useQuery({
    queryKey: qk.adminSettings(),
    queryFn: () =>
      api.get<{ registrationEnabled: boolean; demoEnabled: boolean; smtp: SmtpStatus }>(
        '/admin/settings',
      ),
  });

  const toggleReg = useMutation({
    mutationFn: (registrationEnabled: boolean) =>
      api.put('/admin/settings', { registrationEnabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.adminSettings() }),
  });

  // Turning demo mode on seeds sixteen years of sample data when the account is
  // missing, which takes a while, hence the explicit pending wording below.
  const toggleDemo = useMutation({
    mutationFn: (demoEnabled: boolean) => api.put('/admin/settings', { demoEnabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.adminSettings() }),
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common:actionError')),
  });

  const apply = useMutation({
    mutationFn: ({ user, act }: NonNullable<typeof asked>) =>
      act === 'delete'
        ? api.del(`/admin/users/${user.id}`)
        : api.put(`/admin/users/${user.id}/role`, { role: act }),
    onSuccess: () => {
      setAsked(null);
      setError(null);
      void qc.invalidateQueries({ queryKey: qk.adminUsers() });
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common:actionError')),
  });

  const regOn = settings?.registrationEnabled ?? false;
  // Seeding can take a while, so the box shows the choice being applied instead of
  // snapping back to the server value for the whole request.
  const demoOn = toggleDemo.isPending
    ? (toggleDemo.variables ?? false)
    : (settings?.demoEnabled ?? false);
  const demoSeeding = toggleDemo.isPending && toggleDemo.variables === true;

  return (
    <div className="flex flex-col gap-4">
      {/* Registration control */}
      <Card className="animate-rise">
        <div className="flex flex-wrap items-start justify-between gap-4">
          {/* Same treatment as demo mode below: the text shrinks rather than pushing
              the control onto its own line, which would leave the two cards on this
              page reading differently.

              The title names the thing and stops there. A verb in it ("Allow anyone to
              create an account") is how a checkbox gets read at all, but a switch already
              says whether it is true, so the title would say the same thing twice. The
              sentence under it carries the consequence and does the explaining. */}
          <div className="min-w-0 flex-1">
            <h2 id="admin-registration" className="font-display text-lg tracking-tight">
              {t('admin.registrationTitle')}
            </h2>
            <p className="mt-1 text-sm text-ink-soft">{t('admin.registrationDescription')}</p>
          </div>
          {/* The switch is named by the heading, so the word beside it is free to be
              the state and nothing else. It stays for the eye and hides from the
              reader, which hears the same thing from aria-checked. */}
          <div className="flex shrink-0 items-center gap-2 text-sm">
            <Switch
              checked={regOn}
              disabled={toggleReg.isPending}
              onChange={(next) => toggleReg.mutate(next)}
              labelledBy="admin-registration"
            />
            <span aria-hidden className={regOn ? 'font-medium text-brand' : 'text-ink-soft'}>
              {regOn ? t('admin.registrationOn') : t('admin.registrationOff')}
            </span>
          </div>
        </div>
      </Card>

      {/* Demo mode */}
      <Card className="animate-rise">
        <div className="flex flex-wrap items-start justify-between gap-4">
          {/* The longer description shrinks rather than pushing the switch to its own
              line. Same naming rule as above: the title is the state, not the act. */}
          <div className="min-w-0 flex-1">
            <h2 id="admin-demo" className="font-display text-lg tracking-tight">
              {t('admin.demoTitle')}
            </h2>
            <p className="mt-1 text-sm text-ink-soft">{t('admin.demoDescription')}</p>
            {demoSeeding && (
              <p className="mt-2 text-sm text-brand" role="status">
                {t('admin.demoSeeding')}
              </p>
            )}
            {toggleDemo.isError && error && (
              <p role="alert" className="mt-2 text-sm text-negative">
                {error}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2 text-sm">
            <Switch
              checked={demoOn}
              disabled={toggleDemo.isPending}
              onChange={(next) => {
                setError(null);
                toggleDemo.mutate(next);
              }}
              labelledBy="admin-demo"
            />
            <span aria-hidden className={demoOn ? 'font-medium text-brand' : 'text-ink-soft'}>
              {demoOn ? t('admin.demoOn') : t('admin.demoOff')}
            </span>
          </div>
        </div>
      </Card>

      {/* Mail server. Keyed on what the server answered, so reverting to the
          environment redraws the fields while an ordinary edit keeps what is typed. */}
      {settings && (
        <SmtpCard
          key={`${settings.smtp.source}-${settings.smtp.settings?.host ?? ''}`}
          status={settings.smtp}
        />
      )}

      {/* Users */}
      <Card className="animate-rise overflow-hidden !p-0">
        <div className="border-b border-line px-5 py-4">
          <h2 className="font-display text-lg tracking-tight">{t('admin.usersTitle')}</h2>
          <p className="mt-1 text-sm text-ink-soft">
            {t('admin.usersDescription', { count: users?.length ?? 0 })}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[48rem] text-sm">
            <thead>
              <tr className="whitespace-nowrap border-b border-line text-left text-xs uppercase tracking-wide text-ink-faint">
                <th className="px-5 py-2.5 font-medium">{t('admin.colUser')}</th>
                <th className="px-2.5 py-2.5 font-medium">{t('admin.colRole')}</th>
                <th className="px-2.5 py-2.5 font-medium">{t('admin.colSecurity')}</th>
                <th className="px-2.5 py-2.5 font-medium">{t('admin.colCreated')}</th>
                {/* The one header allowed two lines: the sessions sit under the date below,
                    which is what leaves the dates and the other headers room for one line. */}
                <th className="whitespace-normal px-2.5 py-2.5 font-medium">
                  {t('admin.colLastSeen')}
                </th>
                {/* Counted, right-aligned and tabular, like the two beside it: the
                    keys as a pill inside "Security" put a figure inside a sentence
                    ("1 clé API") in a column otherwise made of states, and said nothing
                    about which readers had none. A column of its own answers both, and
                    it answers by scanning down rather than by reading across. */}
                <th className="px-2.5 py-2.5 text-right font-medium">{t('admin.colKeys')}</th>
                <th className="px-2.5 py-2.5 text-right font-medium">{t('admin.colAccounts')}</th>
                <th className="px-2.5 py-2.5 text-right font-medium">{t('admin.colTx')}</th>
                <th className="px-2.5 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {(users ?? []).map((u) => {
                const name = [u.firstName, u.lastName].filter(Boolean).join(' ');
                const isSelf = u.id === user?.id;
                return (
                  <tr key={u.id} className="border-b border-line last:border-0">
                    <td className="px-5 py-3">
                      <div className="font-medium">
                        {u.username}
                        {isSelf && (
                          <span className="ml-2 text-xs text-ink-faint">{t('admin.you')}</span>
                        )}
                      </div>
                      <div className="text-xs text-ink-faint">
                        {name ? `${name} · ${u.email}` : u.email}
                      </div>
                    </td>
                    <td className="px-2.5 py-3">
                      {u.isDemo ? (
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-soft">
                          {t('admin.demo')}
                        </span>
                      ) : u.role === 'admin' ? (
                        <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                          {t('admin.admin')}
                        </span>
                      ) : (
                        <span className="text-xs text-ink-soft">{t('admin.user')}</span>
                      )}
                      {/* Under the role it moves, as the email sits under the name, so the
                          gesture costs no column of its own. */}
                      {!u.isDemo && !isSelf && (
                        <button
                          type="button"
                          onClick={() => ask(u, u.role === 'admin' ? 'user' : 'admin')}
                          aria-label={t(
                            u.role === 'admin' ? 'admin.revokeAdminOf' : 'admin.makeAdminOf',
                            { username: u.username },
                          )}
                          className="mt-1 block whitespace-nowrap rounded text-xs font-medium text-ink-soft underline underline-offset-2 hover:text-ink pointer-coarse:min-h-9"
                        >
                          {t(u.role === 'admin' ? 'admin.revokeAdmin' : 'admin.makeAdmin')}
                        </button>
                      )}
                    </td>
                    <td className="px-2.5 py-3">
                      {/*
                          The column is scanned down, so the two states have to differ
                          before they are read. They differ by shape first: a checked
                          shield against a struck-through one, which survives greyscale
                          and colour blindness, with --positive/--negative only
                          seconding the shape. The visible label is the accessible name,
                          so the icon is decorative and stays hidden from the reader.

                          Both states carry the same weight now. The pill this replaces
                          gave the enabled account the brand colour and left the one
                          *without* two-factor in --ink-faint, the palest ink there is,
                          so the row that deserves an administrator's attention was the
                          quietest on screen. No background either: measured across the
                          twelve palettes in both modes, --positive and --negative clear
                          4.5:1 on --surface everywhere (4.50 at the tightest, catppuccin
                          light), while on the pill's --surface-2 fifteen of the
                          twenty-four combinations fall under it.
                        */}
                      <span
                        className={clsx(
                          'inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium',
                          u.totpEnabled ? 'text-positive' : 'text-negative',
                        )}
                      >
                        {u.totpEnabled ? (
                          <IconShieldCheck width={14} height={14} aria-hidden="true" />
                        ) : (
                          <IconShieldOff width={14} height={14} aria-hidden="true" />
                        )}
                        {u.totpEnabled ? t('admin.totpOn') : t('admin.totpOff')}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-3 text-ink-soft">
                      {formatDate(u.createdAt)}
                    </td>
                    <td className="px-2.5 py-3 text-ink-soft">
                      {u.lastSeenAt ? (
                        <>
                          <span className="whitespace-nowrap">{formatDate(u.lastSeenAt)}</span>
                          {u.sessions > 0 && (
                            <span className="block text-xs text-ink-faint">
                              {t('admin.sessions', { count: u.sessions })}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-ink-faint">{t('admin.never')}</span>
                      )}
                    </td>
                    <td className="px-2.5 py-3 text-right tabular-nums text-ink-soft">
                      {u.apiKeys}
                    </td>
                    <td className="px-2.5 py-3 text-right tabular-nums text-ink-soft">
                      {u.accounts}
                    </td>
                    <td className="px-2.5 py-3 text-right tabular-nums text-ink-soft">
                      {u.transactions}
                    </td>
                    <td className="px-2.5 py-3 text-right">
                      {!isSelf && (
                        <button
                          onClick={() => ask(u, 'delete')}
                          aria-label={t('admin.deleteUser')}
                          className="inline-flex items-center justify-center rounded p-2 text-ink-faint hover:bg-surface-2 hover:text-negative pointer-coarse:min-h-9 pointer-coarse:min-w-9"
                        >
                          <IconTrash width={16} height={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <QuotesCard />

      {asked && (
        <DialogShell onClose={() => setAsked(null)}>
          <div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id={titleId}
              className={clsx(
                'font-display text-lg tracking-tight',
                asked.act === 'delete' && 'text-negative',
              )}
            >
              {t(ASK[asked.act].title)}
            </h2>
            <p className="mt-2 text-sm text-ink-soft">
              {t(ASK[asked.act].body, { username: asked.user.username })}
            </p>
            {error && (
              <p role="alert" className="mt-3 text-sm text-negative">
                {error}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-3">
              <Button variant="outline" onClick={() => setAsked(null)} disabled={apply.isPending}>
                {t('admin.cancel')}
              </Button>
              <button
                type="button"
                onClick={() => !apply.isPending && apply.mutate(asked)}
                aria-disabled={apply.isPending || undefined}
                className={clsx(
                  'inline-flex items-center gap-2 rounded-[var(--radius-sm)] px-4 py-2.5 text-sm font-medium text-paper hover:opacity-90 aria-disabled:opacity-70',
                  asked.act === 'delete' ? 'bg-negative' : 'bg-brand',
                )}
              >
                {apply.isPending && <Spinner />}
                {t(ASK[asked.act].confirm)}
              </button>
            </div>
          </div>
        </DialogShell>
      )}
    </div>
  );
}
