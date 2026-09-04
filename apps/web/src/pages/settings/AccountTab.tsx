import { useState, type ChangeEvent, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../auth/AuthProvider';
import { downloadBlob } from '../../lib/download';
import { backupFileName } from '../../lib/backup';
import { ACHIEVEMENTS_KEY, rememberDemoAchievement } from '../../lib/achievements';
import { Button, Card, TextField } from '../../components/ui';
import { DemoLock } from '../../components/DemoLock';
import { PasswordRule } from '../../components/PasswordRule';
import { PASSWORD_MIN_LENGTH, passwordLength } from '@badlen/shared';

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
      {/* The heading stays outside the veil deliberately. `inert` takes its subtree out
          of the accessibility tree along with the tab order, so a reader who cannot see
          the blur would otherwise meet a card with a name and nothing inside it: the
          name comes first, then the sentence saying why the rest is locked. */}
      <DemoLock>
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
        {/* The action sits at the right edge of the card, and whatever the card has to
          say about it stays to its left, in reading order: the answer is met on the way
          to the button rather than past it. */}
        <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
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
          <Button onClick={() => mut.mutate()} disabled={!dirty || mut.isPending}>
            {mut.isPending ? '…' : t('profile.save')}
          </Button>
        </div>
      </DemoLock>
    </Card>
  );
}

export function PasswordCard() {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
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
  // `passwordLength` and not `.length`: the server counts code points, and a pre-check
  // counting UTF-16 units lights the button up for a password of emoji four short of the
  // minimum, then lets the refusal arrive from somewhere else entirely.
  const canSubmit =
    current.length > 0 &&
    passwordLength(next) >= PASSWORD_MIN_LENGTH &&
    next === confirm &&
    !mut.isPending;

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('password.title')}</h2>
      <DemoLock>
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
            minLength={PASSWORD_MIN_LENGTH}
            aria-describedby="pw-rule"
            autoComplete="new-password"
          />
          <TextField
            id="pw-cfm"
            label={t('password.confirm')}
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            minLength={PASSWORD_MIN_LENGTH}
            autoComplete="new-password"
          />
        </div>
        {/* Under the row rather than under the middle field: at one column the three
          boxes stack, and a rule sitting between "new" and "confirm" would read as
          belonging to whichever one the eye landed on. */}
        <PasswordRule id="pw-rule" password={next} owner={user ?? undefined} />
        <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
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
          <Button onClick={() => mut.mutate()} disabled={!canSubmit}>
            {mut.isPending ? '…' : t('password.submit')}
          </Button>
        </div>
      </DemoLock>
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
 * One side of the choice a passphrase makes, and the control that makes it: what the
 * file this option produces holds, what it does not, and the radio that picks it.
 *
 * The description and the control are one object. Splitting them, with a switch above
 * deciding and these boxes describing what it decided, scatters one decision over two
 * widgets and leaves a box that can be read but not picked, with the reader clicking
 * beside the thing they are choosing.
 *
 * It is a real radio inside a real label, and not a div with an onClick, because the
 * whole keyboard contract falls out of that structure and has to be hand-written the
 * other way: one tab stop for the pair, arrows moving between them, Space and Enter
 * choosing, and "1 of 2" plus the option's name and state announced. Written by hand,
 * those are four things to get right and four things to lose.
 *
 * The radio is `sr-only` rather than `hidden` or absent: only a focusable control
 * carries that contract, so it stays in the tree and the box is drawn around it.
 *
 * The `+` and the `-` mean present and absent, and nothing else. In the picked box the
 * chip they sit in takes --positive or --negative accordingly, and the reason to write
 * that down is that it was refused here once, on an argument worth keeping: the same
 * absence is the reader's protection on the left (no provider key in a file anyone can
 * open) and the same presence is their exposure on the right (every provider key,
 * behind one passphrase), so a hue read as *good* and *bad* would mean opposite things
 * in the two boxes at once. What the colour claims is narrower and is the only thing it
 * is allowed to claim: polarity of containment, present against absent, the same pair
 * of tokens this app spends on a gain against a loss. The word above each list says
 * which, and the word is what a screen reader reaches; the glyph stays out of the
 * accessible tree because "plus" read aloud before every line is noise where
 * "Contains" is already said. It also stays *drawn*, which is the load-bearing half:
 * remove the colour entirely and the two lists still tell themselves apart, because
 * the sign was never the colour's to carry.
 *
 * Only the picked box is coloured, and the quiet one keeps the grey chip it has today,
 * untouched: this is the third channel of the same promotion the border and the "what
 * you will get" pill already perform, and the option not taken loses nothing by not
 * receiving it. Colouring both would spend the emphasis on the comparison instead of
 * on the file about to be written.
 */
function BackupChoice({
  id,
  title,
  has,
  lacks,
  note,
  selected,
  onSelect,
  children,
}: {
  /** Names the option and every part of it, so the radio can point at each by id. */
  id: string;
  title: string;
  has: string[];
  lacks: string[];
  note: string;
  /**
   * Whether this is the file the export button would produce right now. Promoting the
   * picked one rather than dimming the other is deliberate: the comparison is the whole
   * point, so the option that was not taken has to stay as readable as it was. It is
   * put in retreat by the other being lifted, never by an opacity or a grey that would
   * take its contrast with it. Its title steps back to --ink-soft, which is the body
   * ink of this app and clears 4.5:1 against --surface in all twenty-four palettes
   * (worst: ayu light at 5.14).
   */
  selected: boolean;
  onSelect: () => void;
  /** What belongs to this option and to no other. The passphrase field, for one. */
  children?: ReactNode;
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
              className={clsx(
                'mt-px grid h-4 w-4 shrink-0 place-items-center rounded-[3px] font-mono text-xs leading-none',
                // Filled in the sign's colour with the glyph knocked out in --surface,
                // rather than the colour on the glyph over a grey chip. Filled, the two
                // tokens are measured against --surface, where the floor across all
                // twenty-four palettes is 4.95:1 (nord dark); the other arrangement
                // measures them against --surface-2, where it is 4.50:1, and a glyph
                // this size needs 4.5:1. Both clear it, so the choice between them is
                // not a contrast one: the chip stays filled because it gains weight
                // where the quiet box keeps its grey, which is the direction this
                // screen promotes in.
                //
                // Every figure lives in backupChoiceContrast.test.ts, which reads them
                // off the stylesheet rather than off this comment, so a palette moving
                // under them fails there instead of drifting into prose.
                selected
                  ? clsx('text-surface', sign === '+' ? 'bg-positive' : 'bg-negative')
                  : 'bg-surface-2 text-ink',
              )}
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
    <div
      data-shape={id}
      style={{
        // Set here rather than by a `border-brand` class, for the same reason the
        // Switch's knob sets its ring: index.css closes with an unlayered
        // `* { border-color: var(--line) }`, and unlayered CSS beats every layered
        // rule whatever its specificity. The class version drew --line on both boxes,
        // so the picked one and the other were the same measured colour in Chromium.
        // Undefined leaves that global rule to supply --line, which is what the quiet
        // option wants.
        borderColor: selected ? 'var(--brand)' : undefined,
        // The second pixel, and it is what actually carries the choice. --brand clears
        // 3:1 against --surface everywhere (worst: ayu light at 5.14), so the picked
        // border is visibly *there*; but --brand against --line, which is the whole
        // difference between the two borders, falls to 1.03:1 in high-contrast light,
        // where both tokens are black. In that palette a hue-only highlight does not
        // exist at all, in colour or in greyscale. A ring hugging the border doubles
        // its thickness instead, which is a difference of form and survives the
        // palette that has no hues to spend. Not a wider `border-2`, which would
        // reflow the box by a pixel every time the reader changes their mind; a shadow
        // takes no space. Measured in backupChoiceContrast.test.ts.
        boxShadow: selected ? '0 0 0 1px var(--brand)' : undefined,
      }}
      className={clsx(
        'flex min-w-0 flex-col rounded-[var(--radius-sm)] border',
        'transition-[border-color,box-shadow] duration-[160ms] motion-reduce:transition-none',
        // The focus ring belongs to the box, because the control it is drawn for is
        // one pixel wide and invisible. `:has` is what lets the box wear it.
        'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand',
      )}
    >
      <label className="flex grow cursor-pointer flex-col p-4">
        <input
          type="radio"
          name="backup-shape"
          className="sr-only"
          checked={selected}
          onChange={onSelect}
          // The name is the title alone, and not everything the label wraps: the
          // label is ten lines of comparison, and a radio that announces all of it
          // before saying "selected, 1 of 2" is unusable. aria-labelledby outranks
          // the wrapping label, and the detail follows as the description, which a
          // reader can take or skip.
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-lists ${id}-note`}
        />
        {/* The lists take the slack, so the two notes end up on the same line whatever
            the lists above them weigh. They are the sentence the reader compares. */}
        <div className="grow">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h3
              id={`${id}-title`}
              className={clsx(
                'font-display text-sm tracking-tight',
                selected ? 'font-semibold text-ink' : 'font-medium text-ink-soft',
              )}
            >
              {title}
            </h3>
            {/* The word, so which option is picked does not rest on a border alone. */}
            {selected && (
              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                {t('data.boxActive')}
              </span>
            )}
          </div>
          <div id={`${id}-lists`}>
            {list('+', t('data.boxHas'), has)}
            {list('-', t('data.boxLacks'), lacks)}
          </div>
        </div>
        <p id={`${id}-note`} className="mt-3 border-t border-line pt-3 text-xs text-ink-soft">
          {note}
        </p>
      </label>
      {/* Outside the label and not inside it: a label may wrap exactly one labelable
          control, and the passphrase field is a second one. Inside the box all the
          same, which is the point of putting it here. */}
      {children}
    </div>
  );
}

/**
 * The largest file this screen will read, matching the API's own body limit
 * (`useBodyParser('json', { limit: '25mb' })` in apps/api/src/main.ts). Kept as one
 * number so the sentence the reader gets and the size that is refused cannot drift.
 */
const MAX_IMPORT_MB = 25;
const MAX_IMPORT_BYTES = MAX_IMPORT_MB * 1024 * 1024;

/**
 * The ids the passphrase controls point at each other with.
 *
 * Fixed rather than generated because they are wiring, not decoration: the field has
 * to name the sentence that refused it, and the focus move that refusal performs has
 * to find the field from outside React. One DataCard is on screen at a time, so fixed
 * ids collide with nothing.
 */
const SHAPE_LEGEND_ID = 'data-shape-legend';
const SHAPE_HELP_ID = 'data-shape-help';
const PASSPHRASE_ID = 'data-passphrase';
const PASSPHRASE_ERROR_ID = 'data-passphrase-error';

export function DataCard() {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const qc = useQueryClient();
  const isDemo = user?.isDemo ?? false;
  const [result, setResult] = useState<string | null>(null);
  const [shape, setShape] = useState<RestoreReport['encryption'] | null>(null);
  const [skipped, setSkipped] = useState<RestoreReport['skipped']>([]);
  const [error, setError] = useState<string | null>(null);
  /**
   * Whether the export will be sealed, chosen rather than inferred.
   *
   * A passphrase field standing there always, with an empty one meaning a plain file,
   * never has the reader pick the mode: it is deduced from their inaction. The two
   * boxes below are the choice. It starts on the plain file, so nobody meets a
   * mandatory passphrase they never asked for.
   */
  const [encrypt, setEncrypt] = useState(false);
  /** Set when the refusal below is about the passphrase, so it can be said beside it. */
  const [refusedPassphrase, setRefusedPassphrase] = useState(false);
  // The passphrase the export will be sealed with. Only ever reachable, and only ever
  // sent, while `encrypt` is on.
  const [passphrase, setPassphrase] = useState('');
  // A sealed file waiting for its passphrase: read from disk, not yet sent anywhere.
  const [sealed, setSealed] = useState<unknown | null>(null);
  const [openWith, setOpenWith] = useState('');

  /**
   * Picking the sealed option reveals the field; picking the plain one takes the field
   * and its contents away together.
   *
   * The clearing is not tidiness. A passphrase left in state while the screen says
   * plain is a value the reader believes they put away, and the one thing this whole
   * change exists to remove is a mode that disagrees with what the screen says.
   *
   * What deliberately does *not* happen here is a focus move into the revealed field.
   * It used to, back when a switch made this choice and the field appeared elsewhere
   * on the card, and it was right there: revealing a field far from the control is
   * half a gesture. It is wrong here. These are two radios in one group, so a reader
   * on the keyboard reaches the pair with one Tab and moves between them with the
   * arrows; stealing the focus on the way to the sealed option would drop them into a
   * text field from which no arrow can bring them back to the plain one. The keyboard
   * contract of a radio group is worth more than the head start. The field now sits
   * inside the option it belongs to and is the very next Tab stop, which is the whole
   * reason it was moved there.
   */
  function chooseShape(next: boolean) {
    setEncrypt(next);
    setError(null);
    setRefusedPassphrase(false);
    if (!next) setPassphrase('');
  }

  async function exportData() {
    setError(null);
    setRefusedPassphrase(false);
    /*
      The trap this choice opens, and the reason it is closed here rather than left to
      the server.

      With the sealed option picked, an empty field must never produce a plain file.
      Someone who picks encryption, types nothing because they were interrupted, and
      downloads would hold a file they believe is sealed and which is in fact naked JSON
      carrying their salary, their birth date and every account they have. The server
      cannot catch it:
      an absent passphrase is a legitimate request for a plain export, and that is
      exactly what it would return, with a 200 and a download. So the disagreement
      between what the screen says and what the file is has to be refused here.

      Whitespace alone counts as empty. Ten spaces clear the server's ten-character
      minimum and would seal a backup behind a passphrase nobody can retype. What is
      typed is otherwise sent untouched, spaces and all: trimming a passphrase silently
      changes the reader's secret and breaks the restore that types it back.
    */
    if (encrypt && passphrase.trim() === '') {
      setError(t('data.passphraseRequired'));
      setRefusedPassphrase(true);
      document.getElementById(PASSPHRASE_ID)?.focus();
      return;
    }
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
      // Read off the chosen option and never off the field: the option is the
      // decision, and the field only exists while the sealed one is picked.
      const data = await api.post<unknown>('/data/export', {
        scope: 'full',
        passphrase: encrypt ? passphrase : undefined,
      });
      // Named off the same choice the request is read from, so what the file holds and
      // what its name says can never part: a sealed file is the only one whose lost
      // passphrase has no recourse, and it announces itself in the folder.
      downloadBlob(
        backupFileName({ encrypted: encrypt }),
        JSON.stringify(data, null, 2),
        'application/json',
      );
      // The route records this criterion itself, for every account it may write to. The
      // demonstration is not one of them: it gets its file and the row is deliberately
      // skipped, so the tick is remembered in the browser instead, beside the nine the
      // visitor reports from a page. Without it the milestone stays grey on the one
      // account whose whole purpose is to show what the application does.
      //
      // And on an account the row was written for, the answer holding it has to be asked
      // for again, which is the half no gesture here used to do. Every other reported
      // criterion invalidates from `signalAchievement` the moment the API accepts it;
      // this one is reported by a route of its own, so nothing did, and the card naming
      // the backup waited for the next read — up to a minute later, on whatever page the
      // reader had wandered off to, or not at all while they stayed on this one.
      if (isDemo) rememberDemoAchievement('data_exported');
      else void qc.invalidateQueries({ queryKey: ACHIEVEMENTS_KEY });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('data.exportFailed'));
    }
  }

  const importMut = useMutation({
    mutationFn: (data: unknown) =>
      api.post<RestoreReport>('/data/import', data as Record<string, unknown>),
    onSuccess: (r) => {
      /*
        The count of what came back short belongs in the announced sentence, not only in
        the list below it.

        `result` is the one `role="status"` region on this card, so it is the only thing
        a screen reader hears after a restore. The list of skipped entries is ordinary
        markup: readable, reachable, and silent. Someone who heard "Restored: 4 accounts,
        ..." and nothing else has been told their backup came back whole when it did not.

        So the count joins the sentence, and the list stays where it is. Reading the whole
        list aloud was the other option and is worse: it is long, it arrives at the tensest
        moment of the operation, and it interrupts nothing the reader can act on yet. A
        number tells them to look; the list tells them what at their own pace.

        Nothing is appended when nothing was skipped: an "0 items not restored" tacked
        onto a clean restore turns a plain success into a sentence about failure.
      */
      const summary = t('data.imported', r.restored);
      setResult(
        r.skipped.length > 0
          ? `${summary} ${t('data.importedSkipped', { count: r.skipped.length })}`
          : summary,
      );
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
    // Refused here rather than after the read, because the read is what hurts: a file
    // this size is pulled whole into memory and parsed on the main thread, so the tab
    // froze for as long as it took and then met a 500 at the far end. The limit is the
    // one the API's body parser enforces, and it is named in the sentence: a reader who
    // hits it has a choice to make about their own server.
    if (file.size > MAX_IMPORT_BYTES) {
      setError(t('data.fileTooLarge', { limit: MAX_IMPORT_MB }));
      e.target.value = '';
      return;
    }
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

  /** Written once, drawn in the action row or inside the veil under it. */
  const importControl = (
    <label className="inline-flex cursor-pointer items-center text-sm text-ink-soft">
      {/* The label is the target here, the file input being hidden, and an inline
          label's box is its line: 20px, whatever the padded span inside it draws.
          `inline-flex` gives it the span's box, and the floor goes on the span. */}
      <span className="inline-flex items-center rounded-[var(--radius-sm)] border border-line-strong px-4 py-2.5 hover:bg-surface-2 pointer-coarse:min-h-11">
        {importMut.isPending ? t('data.importing') : t('data.import')}
      </span>
      <input type="file" accept=".json" onChange={onFile} className="hidden" />
    </label>
  );

  return (
    <Card className="animate-rise">
      <h2 className="font-display text-lg tracking-tight">{t('data.title')}</h2>
      <p className="mt-1 text-sm text-ink-soft">{t('data.description')}</p>
      {/*
        The decision, made rather than deduced, and made on the thing being chosen.

        A field that is always shown, with an empty one meaning plain, has the reader
        choose the mode by not touching something. A switch above two boxes that merely
        describe it puts the click beside the thing it picks. The boxes are the control,
        and one radio group is all of it.

        Contents shown rather than folded behind an (i), and that is the decision these
        two boxes exist to make. A short paragraph in their place would say a plain file
        "carries no secret", which is true of provider keys and false of everything a
        reader risks: DataExport in data-io.service.ts puts the investor profile with
        the salary and the birth date, the categorization rules naming the reader's own
        merchants, and every account, position and operation into a file anyone can
        open in a text editor. Such a claim misleads precisely because it is short, so
        hiding these lists behind a hover target would reproduce the failure for every
        reader who does not hover. Two lists of four and two lines are not the density
        that warrants folding.
      */}
      <fieldset
        // The role and the name are spelled out rather than left to the fieldset: a
        // bare fieldset maps to a plain group, and `radiogroup` is what makes an
        // assistive technology treat the pair as one choice. Saying the role means
        // the legend no longer names it on its own, hence aria-labelledby.
        role="radiogroup"
        aria-labelledby={SHAPE_LEGEND_ID}
        aria-describedby={SHAPE_HELP_ID}
        className="mt-4 min-w-0"
      >
        <legend id={SHAPE_LEGEND_ID} className="font-display text-sm font-medium tracking-tight">
          {t('data.shapeLegend')}
        </legend>
        <p id={SHAPE_HELP_ID} className="mt-1 text-sm text-ink-soft">
          {t('data.shapeHelp')}
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <BackupChoice
            id="backup-plain"
            title={t('data.plainTitle')}
            // The wallet addresses lead the list, and they are not there to be
            // complete: `connectorMeta` travels in `accounts` (data-io.service.ts:516),
            // so a plain file carries them, and an address is the one thing in it that
            // cannot be revoked once it is seen. Under "does not contain" it would
            // read as a reason not to worry.
            has={[
              t('data.plainHas1'),
              t('data.plainHas2'),
              t('data.plainHas3'),
              t('data.plainHas4'),
              t('data.plainHas5'),
            ]}
            lacks={[t('data.plainLacks1'), t('data.plainLacks2')]}
            note={t('data.plainNote')}
            selected={!encrypt}
            onSelect={() => chooseShape(false)}
          />
          {/* The argument the old paragraph left out, and the one thing a passphrase is
              actually bought for: the secrets travel decrypted inside the envelope, so
              they depend on the passphrase and never on this instance's
              SECRET_ENCRYPTION_KEY. A plain copy of those columns would only ever open
              on the machine that wrote them. */}
          <BackupChoice
            id="backup-sealed"
            title={t('data.sealedTitle')}
            has={[t('data.sealedHas1'), t('data.sealedHas2'), t('data.sealedHas3')]}
            lacks={[t('data.sealedLacks1')]}
            note={t('data.sealedNote')}
            selected={encrypt}
            onSelect={() => chooseShape(true)}
          >
            {/* Inside the option and not under the pair, which is the second half of
                merging the two objects: the passphrase belongs to this file and to no
                other, and a field sitting below both boxes needed an arrow drawn
                between them to say so. Here nothing has to say it. */}
            {encrypt && (
              <div className="border-t border-line p-4 pt-3">
                <TextField
                  id={PASSPHRASE_ID}
                  label={t('data.passphraseLabel')}
                  type="password"
                  autoComplete="new-password"
                  value={passphrase}
                  aria-invalid={refusedPassphrase ? true : undefined}
                  aria-describedby={refusedPassphrase ? PASSPHRASE_ERROR_ID : undefined}
                  onChange={(e) => {
                    setPassphrase(e.target.value);
                    if (refusedPassphrase) {
                      setRefusedPassphrase(false);
                      setError(null);
                    }
                  }}
                />
                {/* Said beside the field it is about, rather than at the foot of the
                    card where the reader was just sent away from. */}
                {refusedPassphrase && error && (
                  <p id={PASSPHRASE_ERROR_ID} role="alert" className="mt-1.5 text-sm text-negative">
                    {error}
                  </p>
                )}
              </div>
            )}
          </BackupChoice>
        </div>
      </fieldset>
      <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
        <Button onClick={exportData}>{t('data.export')}</Button>
        {!isDemo && importControl}
      </div>
      {/* The one half-locked card in the settings, and deliberately so: the export works
          on the demonstration account and taking a backup is one of the things a visitor
          is meant to try, milestone included. Restoring a file over it is the write that
          would take the demonstration away from the next reader, so it is the restore
          alone that goes behind the veil — and it leaves the action row to get there,
          rather than sitting hatched beside a button that works. */}
      {isDemo && <DemoLock className="mt-4 flex flex-col items-end">{importControl}</DemoLock>}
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
          <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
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
            <Button
              onClick={() => {
                setError(null);
                importMut.mutate({ ...(sealed as object), passphrase: openWith });
              }}
              disabled={!openWith || importMut.isPending}
            >
              {importMut.isPending ? t('data.importing') : t('data.openAndRestore')}
            </Button>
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
      {/* One alert at a time: the passphrase refusal already said itself beside the
          field, so repeating it here would have a reader hear it twice. */}
      {error && !refusedPassphrase && (
        <p role="alert" className="mt-3 text-sm text-negative">
          {error}
        </p>
      )}
    </Card>
  );
}
