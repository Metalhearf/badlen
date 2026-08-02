import { useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../auth/AuthProvider';
import { downloadBlob } from '../../lib/download';
import { resetAchievements } from '../../lib/achievements';
import { resetCourseProgress } from '../../lib/courseProgress';
import { Button, Card, TextField } from '../../components/ui';

export function ProfileCard() {
  const { t } = useTranslation('settings');
  const { user, refresh } = useAuth();
  const [username, setUsername] = useState(user?.username ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: () => api.patch('/auth/me', { username, email }),
    onSuccess: async () => {
      setErr(null);
      await refresh();
      setMsg(t('profile.saved'));
    },
    onError: (e) => {
      setMsg(null);
      setErr(e instanceof ApiError ? e.message : t('common.failure'));
    },
  });

  const dirty = username !== user?.username || email !== user?.email;

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('profile.title')}</h2>
      <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
        <TextField
          id="p-username"
          label={t('profile.username')}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          spellCheck={false}
        />
        <TextField
          id="p-email"
          label={t('profile.email')}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          spellCheck={false}
        />
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Button onClick={() => mut.mutate()} disabled={!dirty || mut.isPending}>
          {mut.isPending ? '…' : t('profile.save')}
        </Button>
        {msg && (
          <span role="status" className="text-sm text-positive">
            {msg}
          </span>
        )}
        {err && (
          <span role="alert" className="text-sm text-negative">
            {err}
          </span>
        )}
      </div>
    </Card>
  );
}

export function PasswordCard() {
  const { t } = useTranslation('settings');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: () => api.post('/auth/password', { currentPassword: current, newPassword: next }),
    onSuccess: () => {
      setErr(null);
      setCurrent('');
      setNext('');
      setConfirm('');
      setMsg(t('password.changed'));
    },
    onError: (e) => {
      setMsg(null);
      setErr(e instanceof ApiError ? e.message : t('common.failure'));
    },
  });

  const mismatch = confirm.length > 0 && next !== confirm;
  const canSubmit = current.length > 0 && next.length >= 10 && next === confirm && !mut.isPending;

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('password.title')}</h2>
      <div className="grid grid-cols-3 gap-4 max-sm:grid-cols-1">
        <TextField
          id="pw-cur"
          label={t('password.current')}
          type="password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          autoComplete="current-password"
        />
        <TextField
          id="pw-new"
          label={t('password.new')}
          type="password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          autoComplete="new-password"
        />
        <TextField
          id="pw-cfm"
          label={t('password.confirm')}
          type="password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
        />
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Button onClick={() => mut.mutate()} disabled={!canSubmit}>
          {mut.isPending ? '…' : t('password.submit')}
        </Button>
        {mismatch && (
          <span role="alert" className="text-sm text-negative">
            {t('password.mismatch')}
          </span>
        )}
        {msg && (
          <span role="status" className="text-sm text-positive">
            {msg}
          </span>
        )}
        {err && (
          <span role="alert" className="text-sm text-negative">
            {err}
          </span>
        )}
      </div>
    </Card>
  );
}

/**
 * What POST /data/import answers with: what it wrote, table by table, and everything it
 * declined to write with the reason. The second list is the point of the shape: a
 * restore that came back short has to say so somewhere, and here is where a reader
 * looks.
 */
interface RestoreReport {
  schemaVersion: number;
  scope: string;
  /** Which of the two shapes the restore received: a plain file, or a sealed one. */
  encryption: 'none' | 'passphrase';
  restored: Record<string, number>;
  skipped: Array<{ what: string; count: number; reason: string }>;
}

/** Tells a sealed backup from a plain export, on the key only the sealed one carries. */
function isSealed(file: unknown): boolean {
  return (
    typeof file === 'object' &&
    file !== null &&
    (file as { badlenEncryptedBackup?: unknown }).badlenEncryptedBackup === 1
  );
}

/**
 * One side of the choice a passphrase makes: what the file it produces holds, and
 * what it does not.
 *
 * The `+` and the `-` mean present and absent, and nothing else. They are drawn
 * identically on purpose, same chip, same ink, only the glyph differing, because the
 * two signs carry no verdict and a colour would give them one. Green and red cannot
 * be made to tell this truth: the same absence is the reader's protection on the left
 * (no provider key in a file that anyone can open) and the same presence is their
 * exposure on the right (every provider key, behind one passphrase). A hue mapped to
 * the sign would therefore mean the opposite thing in the two boxes at once. The
 * heading above each list says the word instead, which is also what a screen reader
 * reaches, and the glyph is left out of the accessible tree because "plus" read aloud
 * before every line is noise where "Contains" is already said.
 */
function BackupBox({
  title,
  has,
  lacks,
  note,
}: {
  title: string;
  has: string[];
  lacks: string[];
  note: string;
}) {
  const { t } = useTranslation('settings');
  const list = (sign: '+' | '-', heading: string, items: string[]) => (
    <>
      <p className="mt-3 text-xs font-medium uppercase tracking-wider text-ink-faint">{heading}</p>
      <ul className="mt-1.5 space-y-1.5">
        {items.map((item) => (
          <li key={item} className="flex gap-2 text-sm text-ink-soft">
            <span
              aria-hidden
              className="mt-px grid h-4 w-4 shrink-0 place-items-center rounded-[3px] bg-surface-2 font-mono text-xs leading-none text-ink"
            >
              {sign}
            </span>
            <span className="min-w-0">{item}</span>
          </li>
        ))}
      </ul>
    </>
  );
  return (
    <div className="flex min-w-0 flex-col rounded-[var(--radius-sm)] border border-line p-4">
      {/* The lists take the slack, so the two notes end up on the same line whatever
          the lists above them weigh. They are the sentence the reader compares. */}
      <div className="grow">
        <h3 className="font-display text-sm font-medium tracking-tight">{title}</h3>
        {list('+', t('data.boxHas'), has)}
        {list('-', t('data.boxLacks'), lacks)}
      </div>
      <p className="mt-3 border-t border-line pt-3 text-xs text-ink-soft">{note}</p>
    </div>
  );
}

export function DataCard() {
  const { t } = useTranslation('settings');
  const qc = useQueryClient();
  const [result, setResult] = useState<string | null>(null);
  const [shape, setShape] = useState<RestoreReport['encryption'] | null>(null);
  const [skipped, setSkipped] = useState<RestoreReport['skipped']>([]);
  const [error, setError] = useState<string | null>(null);
  // The passphrase the export will be sealed with. Empty means no encryption at all,
  // which is the default and leaves the file exactly what it has always been.
  const [passphrase, setPassphrase] = useState('');
  // A sealed file waiting for its passphrase: read from disk, not yet sent anywhere.
  const [sealed, setSealed] = useState<unknown | null>(null);
  const [openWith, setOpenWith] = useState('');

  async function exportData() {
    setError(null);
    try {
      // The full scope, and one button. A reader who clicks this is taking their
      // backup, and a backup that quietly leaves out the daily snapshots, the price
      // history and the achievement dates is not one: those three recompute, but not
      // identically. A point dated two years ago rests on balances and prices of two
      // years ago, and an unlock date does not re-derive from a criterion that merely
      // happens to still be true. The price of that is a much larger file for someone
      // with years of prices, and it is the price of the word "backup".
      //
      // Through a body and never a query string: a passphrase in a URL is a passphrase
      // in the access log and in the browser history.
      const data = await api.post<unknown>('/data/export', {
        scope: 'full',
        passphrase: passphrase || undefined,
      });
      // Full timestamp (YYYY-MM-DD_HH-MM-SS) so we do not overwrite an export from the same day.
      const stamp = new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
      downloadBlob(
        `badlen-export-${stamp}.json`,
        JSON.stringify(data, null, 2),
        'application/json',
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('data.exportFailed'));
    }
  }

  const importMut = useMutation({
    mutationFn: (data: unknown) =>
      api.post<RestoreReport>('/data/import', data as Record<string, unknown>),
    onSuccess: (r) => {
      setResult(t('data.imported', r.restored));
      setShape(r.encryption);
      setSkipped(r.skipped);
      setSealed(null);
      setOpenWith('');
      void qc.invalidateQueries();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('data.importFailed')),
  });

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    setError(null);
    setResult(null);
    setShape(null);
    setSkipped([]);
    setSealed(null);
    setOpenWith('');
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      // A sealed file cannot be sent yet: it needs the passphrase beside it, and the
      // passphrase is never in the file. So it waits here until the reader types one.
      if (isSealed(parsed)) setSealed(parsed);
      else importMut.mutate(parsed);
    } catch {
      setError(t('data.invalidJson'));
    }
    e.target.value = '';
  }

  return (
    <Card className="animate-rise">
      <h2 className="font-display text-lg tracking-tight">{t('data.title')}</h2>
      <p className="mt-1 text-sm text-ink-soft">{t('data.description')}</p>
      <div className="mt-4 max-w-md">
        <TextField
          label={t('data.passphraseLabel')}
          type="password"
          autoComplete="new-password"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
        />
      </div>
      {/*
        What the field above decides, in the two files it decides between.
        Contents shown rather than folded behind an (i), and that is the decision the
        two boxes replace a paragraph to make. The paragraph said a plain file "carries
        no secret", which is true of provider keys and false of everything a reader
        risks: DataExport in data-io.service.ts puts the investor profile with the
        salary and the birth date, the categorization rules naming the reader's own
        merchants, and every account, position and operation into a file anyone can
        open in a text editor. That claim misled precisely because it was short, so
        hiding its replacement behind a hover target would reproduce the failure for
        every reader who does not hover. Two lists of four and two lines are not the
        density that warrants folding; the run-on sentence they replace was.
      */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <BackupBox
          title={t('data.plainTitle')}
          has={[t('data.plainHas1'), t('data.plainHas2'), t('data.plainHas3'), t('data.plainHas4')]}
          lacks={[t('data.plainLacks1'), t('data.plainLacks2')]}
          note={t('data.plainNote')}
        />
        {/* The argument the old paragraph left out, and the one thing a passphrase is
            actually bought for: the secrets travel decrypted inside the envelope, so
            they depend on the passphrase and never on this instance's
            SECRET_ENCRYPTION_KEY. A plain copy of those columns would only ever open
            on the machine that wrote them. */}
        <BackupBox
          title={t('data.sealedTitle')}
          has={[t('data.sealedHas1'), t('data.sealedHas2'), t('data.sealedHas3')]}
          lacks={[t('data.sealedLacks1')]}
          note={t('data.sealedNote')}
        />
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={exportData}>{t('data.export')}</Button>
        <label className="cursor-pointer text-sm text-ink-soft">
          <span className="rounded-[var(--radius-sm)] border border-line-strong px-4 py-2.5 hover:bg-surface-2">
            {importMut.isPending ? t('data.importing') : t('data.import')}
          </span>
          <input type="file" accept=".json" onChange={onFile} className="hidden" />
        </label>
      </div>
      {/* A sealed file that has been chosen and not yet opened. */}
      {sealed !== null && (
        <div className="mt-4 max-w-md rounded-[var(--radius-sm)] border border-line p-4">
          <p className="text-sm text-ink-soft">{t('data.sealedFileChosen')}</p>
          <div className="mt-3">
            <TextField
              label={t('data.openPassphraseLabel')}
              type="password"
              autoComplete="off"
              value={openWith}
              onChange={(e) => setOpenWith(e.target.value)}
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button
              onClick={() => {
                setError(null);
                importMut.mutate({ ...(sealed as object), passphrase: openWith });
              }}
              disabled={!openWith || importMut.isPending}
            >
              {importMut.isPending ? t('data.importing') : t('data.openAndRestore')}
            </Button>
            <button
              type="button"
              className="text-sm text-ink-soft hover:text-ink"
              onClick={() => {
                setSealed(null);
                setOpenWith('');
              }}
            >
              {t('data.cancelSealed')}
            </button>
          </div>
        </div>
      )}
      {result && (
        <p role="status" className="mt-3 text-sm text-positive">
          {result}
        </p>
      )}
      {/* Which of the two shapes came back, said rather than left to be guessed from
          the counts: the two files carry different things. */}
      {shape && (
        <p className="mt-1 text-sm text-ink-soft">
          {shape === 'passphrase' ? t('data.restoredSealed') : t('data.restoredPlain')}
        </p>
      )}
      {/* What the restore did not put back. Shown next to what it did, because a
          backup that comes back short is only useful if it says where. */}
      {skipped.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm text-ink-soft">
          {skipped.map((s, i) => (
            <li key={`${s.what}-${i}`}>
              <span className="text-ink">{s.what}</span>
              {s.count > 0 && <span className="font-mono"> ({s.count})</span>} {s.reason}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-negative">
          {error}
        </p>
      )}
    </Card>
  );
}

/**
 * Starting the guided path over. Two separate things, because they are separate
 * losses: the achievements (only the reported facts are really forgotten, the rest
 * is recomputed from the data, so no step becomes impossible) and the place in the
 * course, which is genuinely erased.
 *
 * The title used to be "Start over", which promised the whole account and delivered
 * two rows of course progress. A title has to name what the button under it does,
 * and this one sits in a "Data" tab where the neighbouring cards really do erase
 * things: a reader who reads "start over" and clicks expecting a clean slate has been
 * misled by the heading rather than by the button. So it says progress, because
 * progress is all it touches, and the sentence below it still names what it leaves
 * alone.
 */
export function ProgressResetCard() {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const isDemo = user?.isDemo ?? false;
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const achievements = useMutation({
    mutationFn: resetAchievements,
    onSuccess: () => setDone(t('progressReset.doneAchievements')),
    onError: (e) => setError(e instanceof ApiError ? e.message : t('progressReset.failed')),
  });
  const course = useMutation({
    mutationFn: resetCourseProgress,
    onSuccess: () => setDone(t('progressReset.doneCourse')),
    onError: (e) => setError(e instanceof ApiError ? e.message : t('progressReset.failed')),
  });

  function run(mut: { mutate: () => void }, confirmKey: string) {
    setDone(null);
    setError(null);
    if (!window.confirm(t(confirmKey))) return;
    mut.mutate();
  }

  return (
    <Card className="animate-rise">
      <h2 className="font-display text-lg tracking-tight">{t('progressReset.title')}</h2>
      <p className="mt-1 text-sm text-ink-soft">{t('progressReset.description')}</p>
      {isDemo ? (
        <p className="mt-4 text-sm text-ink-faint">{t('danger.demoBlocked')}</p>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            onClick={() => run(achievements, 'progressReset.confirmAchievements')}
            disabled={achievements.isPending}
          >
            {t('progressReset.achievements')}
          </Button>
          <Button
            variant="outline"
            onClick={() => run(course, 'progressReset.confirmCourse')}
            disabled={course.isPending}
          >
            {t('progressReset.course')}
          </Button>
        </div>
      )}
      {done && (
        <p role="status" className="mt-3 text-sm text-positive">
          {done}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-negative">
          {error}
        </p>
      )}
    </Card>
  );
}

/** What DELETE /data/financial answers with: what went, table by table. */
interface WipeReport {
  deleted: Record<string, number>;
}

/**
 * Erasing the figures and keeping the account, which is the thing that was missing
 * between the two cards around it.
 *
 * Above it, the progress reset touches no figure. Below it, deleting the account takes
 * the email, the password, the second factor and the API keys as well. Between them
 * there was nothing, so a reader who botched an import or typed test figures before the
 * real ones had to destroy their identity and build it again.
 *
 * The confirmation is DangerZoneCard's, deliberately, down to the modal and the backup
 * button inside it: the sequence is export then destroy, and the offer belongs at the
 * moment of the gesture rather than only at the top of the tab. One step is left out,
 * the typed username, and that is the whole difference in weight between the two: this
 * one leaves the reader able to sign in and restore the file they just took. The
 * password stays, because the act is not undoable and an unattended browser is the
 * threat.
 *
 * What the confirmation has to say out loud is the price nothing on the screen shows:
 * the price history dies with the securities, so years of daily quotes have to be
 * downloaded again, one provider call at a time. That is the real cost of the button
 * and the reason a reader may want to think twice.
 *
 * The one place it does not copy DangerZoneCard is where the modal is mounted, and that
 * is not a preference either. `animate-rise` finishes on `transform: translateY(0)` and
 * keeps it (`both`), and a non-none transform makes an element a stacking context: every
 * `Card` on this tab is one, so `z-50` inside a card only ever means "on top within this
 * card", and the DOM order decides the rest. DangerZoneCard's own modal works purely
 * because that card is the last one on the tab, with nothing after it to win. This card
 * has the danger zone below it, and a browser showed the consequence: the modal is
 * painted and the card below intercepts every click on it, so the backup button and the
 * confirm button cannot be pressed at all. A portal takes the dialog out of the card
 * entirely, which is the fix that does not depend on where the card sits.
 */
export function FinancialWipeCard() {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [backedUp, setBackedUp] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isDemo = user?.isDemo ?? false;

  // The same full-scope backup the card above offers, at the moment it is most wanted.
  async function downloadBackup() {
    setError(null);
    try {
      const data = await api.get<unknown>('/data/export?scope=full');
      const stamp = new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
      downloadBlob(
        `badlen-backup-${stamp}.json`,
        JSON.stringify(data, null, 2),
        'application/json',
      );
      setBackedUp(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('common.failure'));
    }
  }

  const wipe = useMutation({
    mutationFn: () => api.del<WipeReport>('/data/financial', { password }),
    onSuccess: (report) => {
      setError(null);
      setDone(t('wipe.done', report.deleted));
      close();
      // Every screen of the app is now looking at figures that are gone.
      void qc.invalidateQueries();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common.failure')),
  });

  function close() {
    setOpen(false);
    setPassword('');
    setError(null);
  }

  return (
    <>
      <Card className="animate-rise border-negative/40">
        <h2 className="font-display text-lg tracking-tight text-negative">{t('wipe.title')}</h2>
        <p className="mt-1 text-sm text-ink-soft">{t('wipe.description')}</p>
        {/* Said on the card and not only in the modal: what stays is the reason somebody
            picks this over deleting the account, so it is what they are looking for. */}
        <p className="mt-2 text-sm text-ink-soft">{t('wipe.kept')}</p>
        {isDemo ? (
          <p className="mt-4 text-sm text-ink-faint">{t('danger.demoBlocked')}</p>
        ) : (
          <div className="mt-4">
            <button
              onClick={() => {
                setDone(null);
                setOpen(true);
              }}
              className="rounded-[var(--radius-sm)] border border-negative/50 px-4 py-2.5 text-sm font-medium text-negative hover:bg-negative/10"
            >
              {t('wipe.action')}
            </button>
          </div>
        )}

        {done && (
          <p role="status" className="mt-3 text-sm text-positive">
            {done}
          </p>
        )}
        {!open && error && (
          <p role="alert" className="mt-3 text-sm text-negative">
            {error}
          </p>
        )}
      </Card>

      {/* On document.body, for the reason in the docblock: inside the card, the card
          below this one takes every click on it. */}
      {open &&
        createPortal(
          <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={close}>
            <div
              role="dialog"
              aria-modal="true"
              className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="font-display text-lg tracking-tight text-negative">
                {t('wipe.confirmTitle')}
              </h2>
              <p className="mt-2 text-sm text-ink-soft">{t('wipe.confirmBody')}</p>
              {/* The cost a reader cannot see anywhere else: the quotes have to come back
                  down from the providers, day by day, and that is not a click. */}
              <p className="mt-2 text-sm text-ink-soft">{t('wipe.confirmPrices')}</p>

              <button
                onClick={downloadBackup}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-line-strong px-4 py-2.5 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink"
              >
                {backedUp ? t('danger.backedUp') : t('danger.backup')}
              </button>

              <div className="mt-4">
                <TextField
                  id="wipe-pw"
                  type="password"
                  label={t('danger.passwordLabel')}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </div>

              {error && (
                <p role="alert" className="mt-3 text-sm text-negative">
                  {error}
                </p>
              )}

              <div className="mt-5 flex justify-end gap-3">
                <Button variant="outline" onClick={close} disabled={wipe.isPending}>
                  {t('danger.cancel')}
                </Button>
                <button
                  onClick={() => wipe.mutate()}
                  disabled={password.length === 0 || wipe.isPending}
                  className="rounded-[var(--radius-sm)] bg-negative px-4 py-2.5 text-sm font-medium text-paper hover:opacity-90 disabled:opacity-40"
                >
                  {wipe.isPending ? '…' : t('wipe.confirmAction')}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** The server's answer to whether this account may delete itself. */
interface AccountDeletion {
  allowed: boolean;
  blockedBy?: 'demo' | 'lastAdmin';
  lastRealUser: boolean;
}

// Danger zone: permanently delete the account. Guarded by a backup prompt, the
// password and a typed username confirmation. Disabled for the demo account, and
// for the last administrator of an instance other people still use.
export function DangerZoneCard() {
  const { t } = useTranslation('settings');
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmName, setConfirmName] = useState('');
  const [backedUp, setBackedUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isDemo = user?.isDemo ?? false;

  // Asked here rather than discovered on submit: whether this account may go is a
  // question about the whole instance, which the session alone cannot answer.
  const deletion = useQuery({
    queryKey: ['account-deletion'],
    queryFn: () => api.get<AccountDeletion>('/auth/me/deletion'),
    enabled: !isDemo,
  });
  const blocked = deletion.data?.allowed === false;
  const lastRealUser = deletion.data?.lastRealUser ?? false;

  async function downloadBackup() {
    setError(null);
    try {
      const data = await api.get<unknown>('/data/export?scope=full');
      const stamp = new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
      downloadBlob(
        `badlen-backup-${stamp}.json`,
        JSON.stringify(data, null, 2),
        'application/json',
      );
      setBackedUp(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('common.failure'));
    }
  }

  const del = useMutation({
    mutationFn: () => api.del('/auth/me', { password }),
    onSuccess: async () => {
      await logout();
      navigate('/connexion', { replace: true });
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common.failure')),
  });

  const canDelete = password.length > 0 && confirmName === user?.username && !del.isPending;

  function close() {
    setOpen(false);
    setPassword('');
    setConfirmName('');
    setError(null);
  }

  return (
    <Card className="animate-rise border-negative/40">
      <h2 className="font-display text-lg tracking-tight text-negative">{t('danger.title')}</h2>
      <p className="mt-1 text-sm text-ink-soft">{t('danger.description')}</p>
      {isDemo ? (
        <p className="mt-4 text-sm text-ink-faint">{t('danger.demoBlocked')}</p>
      ) : blocked ? (
        <p className="mt-4 text-sm text-ink-faint">{t('danger.lastAdminBlocked')}</p>
      ) : (
        <div className="mt-4">
          <button
            onClick={() => setOpen(true)}
            disabled={deletion.isPending}
            className="rounded-[var(--radius-sm)] border border-negative/50 px-4 py-2.5 text-sm font-medium text-negative hover:bg-negative/10 disabled:opacity-40"
          >
            {t('danger.delete')}
          </button>
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={close}>
          <div
            className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display text-lg tracking-tight text-negative">
              {t('danger.confirmTitle')}
            </h2>
            <p className="mt-2 text-sm text-ink-soft">{t('danger.confirmBody')}</p>
            {/* Nobody else to strand, so this one is warned rather than refused.
                Announced: it is the one sentence of this dialog that must be heard. */}
            {lastRealUser && (
              <p
                role="alert"
                className="mt-3 rounded-[var(--radius-sm)] border border-negative/40 bg-negative/5 p-3 text-sm text-negative"
              >
                {t('danger.lastUserWarning')}
              </p>
            )}

            {/* Step 1: offer a full backup first. */}
            <button
              onClick={downloadBackup}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-line-strong px-4 py-2.5 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink"
            >
              {backedUp ? t('danger.backedUp') : t('danger.backup')}
            </button>

            {/* Step 2: password + typed username. */}
            <div className="mt-4 flex flex-col gap-3">
              <TextField
                id="del-pw"
                type="password"
                label={t('danger.passwordLabel')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
              <TextField
                id="del-confirm"
                label={t('danger.confirmLabel', { username: user?.username ?? '' })}
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                spellCheck={false}
                autoComplete="off"
              />
            </div>

            {error && (
              <p role="alert" className="mt-3 text-sm text-negative">
                {error}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-3">
              <Button variant="outline" onClick={close} disabled={del.isPending}>
                {t('danger.cancel')}
              </Button>
              <button
                onClick={() => del.mutate()}
                disabled={!canDelete}
                className="rounded-[var(--radius-sm)] bg-negative px-4 py-2.5 text-sm font-medium text-paper hover:opacity-90 disabled:opacity-40"
              >
                {del.isPending ? '…' : t('danger.confirmDelete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
