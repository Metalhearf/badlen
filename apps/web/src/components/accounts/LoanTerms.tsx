import { useState, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { accountCategoryOf } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import type { AccountRow } from '../../lib/accounts';
import { decimalInput } from '../../lib/decimal';
import { formatEur, formatNumber } from '../../lib/format';
import { Money } from '../../lib/privacy';
import type { LoanRow, RealEstateResponse } from '../../lib/realEstate';
import { LoadError } from '../LoadError';
import { Button, Card, Loading, TextField } from '../ui';

/**
 * What a loan was borrowed on: the amount, the rate and the term.
 *
 * The three columns the amortization is built from, and until now the property dialog
 * wrote them and nothing else did. A loan that funds no property never reaches that
 * dialog -- one added from Ajouter › Emprunt, one whose property was deleted, one funding
 * a SCPI -- so its terms were unwritable for ever, the real-estate page drew it read-only,
 * and its card there said "il manque le capital emprunté, la durée ou le jour de départ"
 * about three facts the reader had no way to state. The day was given its door on the card above
 * this one; these are the other two, plus the rate they are read with.
 *
 * WHICH LOANS GET THE CARD is asked of what the other door actually does, and this card
 * can ask it exactly where the one above had to approximate: `AccountRow` carries no
 * `linkedAccountId`, but `/real-estate` -- read here for the terms themselves -- names the
 * property each loan funds. So the card is withheld from a loan a property card on the
 * real-estate page is drawing, which is the door, and offered to every other loan. The
 * test is that page's own (`RealEstate.tsx`, `physical`): paper real estate has left it,
 * so a loan funding a SCPI is one of the loans with no door rather than one of the linked
 * ones.
 */
export function LoanTerms({ account, onChanged }: { account: AccountRow; onChanged: () => void }) {
  const { t } = useTranslation('wealth');
  const isLoan = account.type === 'loan';
  /* The same key the tab invalidates after a write, so a save here redraws the figures
     this card opened on. Asked only of a loan: every other account on this tab would be
     paying for a route that has nothing to say about it. */
  const { data, isError, isFetching, isLoading, refetch } = useQuery({
    queryKey: qk.realEstate(),
    queryFn: () => api.get<RealEstateResponse>('/real-estate'),
    enabled: isLoan,
  });

  // After the hooks, which run on every account whatever its type.
  if (!isLoan) return null;

  const loan = data?.loans.find((it) => it.accountId === account.id) ?? null;
  const funded = data?.properties.some(
    (p) =>
      p.loan?.accountId === account.id &&
      accountCategoryOf({ type: 'real_estate', realEstateKind: p.kind }) !== 'papier',
  );
  if (funded) return null;

  return (
    <Card>
      <h2 className="text-sm font-medium">{t('accounts.settings.loanTerms.title')}</h2>
      <p className="measure-line mt-1 text-xs text-ink-faint">
        {t('accounts.settings.loanTerms.hint')}
        {account.archived ? '' : ` ${t('accounts.settings.loanTerms.blankKeeps')}`}
      </p>

      {isError && !data && (
        <LoadError inline onRetry={() => void refetch()} retrying={isFetching} />
      )}
      {isLoading && <Loading label={t('loading')} />}
      {loan &&
        (account.archived ? (
          <Stated loan={loan} />
        ) : (
          <TermsForm account={account} loan={loan} onChanged={onChanged} />
        ))}
    </Card>
  );
}

/**
 * The three terms of a closed loan, which is read and not written like the rest of this
 * tab.
 *
 * A dash where the route answers nothing, and what "nothing" is differs per column: the
 * two decimals come back as zero when no one ever wrote them, so a zero is read as unsaid
 * -- a loan borrowed at 0 % is then a dash here, and it is the one reading this response
 * cannot tell apart from silence. The term is nullable and says so itself.
 */
function Stated({ loan }: { loan: LoanRow }) {
  const labels = useTermLabels();

  return (
    <dl className="mt-4 flex flex-col gap-2 text-sm">
      <Term label={labels.principal}>
        {loan.originalPrincipal > 0 ? <Money>{formatEur(loan.originalPrincipal)}</Money> : '—'}
      </Term>
      <Term label={labels.rate}>
        {loan.ratePct > 0 ? formatNumber(loan.ratePct, { decimals: 2 }) : '—'}
      </Term>
      <Term label={labels.term}>{loan.termMonths !== null ? loan.termMonths : '—'}</Term>
    </dl>
  );
}

/** One term and what it is, on the one line a definition list gives it. */
function Term({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <dt className="text-ink-soft">{label}</dt>
      <dd className="tnum font-medium">{children}</dd>
    </div>
  );
}

/**
 * The form that states the three terms, opened on what this loan carries.
 *
 * Prefilled, and only what moved is sent, which is the shape the rates card at the foot of
 * this tab already has: a reader correcting 240 months to 300 must not have to retype the
 * two figures they agree with, and an untouched Enregistrer must not restate three of them
 * over a row the property dialog may have moved since this tab was opened.
 *
 * A BLANK FIELD KEEPS WHAT IS ON RECORD, and the hint above says so out loud because it is
 * the one thing here a reader cannot guess. It is not this card's choice: the route can
 * empty none of the three -- the two decimals take a decimal and not the empty string
 * every clearable field on it takes, the term a number -- so a blank box has nowhere to
 * send, and a Retirer button beside the date card's own would promise a gesture the API
 * refuses.
 *
 * Each field is checked here rather than left to the route, so the reader is told which of
 * the three is wrong instead of reading one 400 about all of them, in a sentence naming it
 * with the very label drawn over the box.
 */
function TermsForm({
  account,
  loan,
  onChanged,
}: {
  account: AccountRow;
  loan: LoanRow;
  onChanged: () => void;
}) {
  const { t } = useTranslation('wealth');
  const labels = useTermLabels();
  /* Empty rather than on a zero the reader never typed: the route answers 0 for either
     decimal column when nobody has written it (see `Stated`). */
  const [principal, setPrincipal] = useState(
    loan.originalPrincipal > 0 ? String(loan.originalPrincipal) : '',
  );
  const [rate, setRate] = useState(loan.ratePct > 0 ? String(loan.ratePct) : '');
  const [term, setTerm] = useState(loan.termMonths !== null ? String(loan.termMonths) : '');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: (body: Record<string, string | number>) =>
      api.patch(`/accounts/${account.id}`, body),
    onSuccess: () => {
      setSaved(t('accounts.settings.loanTerms.saved'));
      onChanged();
    },
    // A write that failed and says nothing reads as a write that worked.
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  const submit = () => {
    setError(null);
    setSaved(null);
    const body: Record<string, string | number> = {};

    if (principal.trim() !== '') {
      const value = decimalInput(principal);
      if (value === undefined || !/^\d+(\.\d{1,2})?$/.test(value) || Number(value) <= 0) {
        return setError(t('accounts.settings.loanTerms.badPrincipal', { field: labels.principal }));
      }
      if (Number(value) !== loan.originalPrincipal) body.loanOriginalPrincipal = value;
    }
    if (rate.trim() !== '') {
      const value = decimalInput(rate);
      if (value === undefined || !/^\d+(\.\d{1,4})?$/.test(value) || Number(value) > 100) {
        return setError(t('accounts.settings.loanTerms.badRate', { field: labels.rate }));
      }
      if (Number(value) !== loan.ratePct) body.loanRatePct = value;
    }
    if (term.trim() !== '') {
      if (!/^\d+$/.test(term.trim()) || Number(term) < 1) {
        return setError(t('accounts.settings.loanTerms.badTerm', { field: labels.term }));
      }
      if (Number(term) !== loan.termMonths) body.loanTermMonths = Number(term);
    }

    // Nothing moved: no request, and a line that says so rather than a confirmation over a
    // row no column of which changed.
    if (Object.keys(body).length === 0) {
      return setSaved(t('accounts.settings.loanTerms.unchanged'));
    }
    mut.mutate(body);
  };

  return (
    <form
      className="mt-4 flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {/* `inputMode` and not `type="number"`: a stepped number field refuses an off-step
          entry silently, and a rate of 2,375 is exactly that. */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-wrap gap-3 [&>*]:w-44">
          <TextField
            id={`loan-principal-${account.id}`}
            label={labels.principal}
            inputMode="decimal"
            value={principal}
            onChange={(e) => setPrincipal(e.target.value)}
            placeholder="—"
          />
          <TextField
            id={`loan-rate-${account.id}`}
            label={labels.rate}
            inputMode="decimal"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            placeholder="—"
          />
          <TextField
            id={`loan-term-${account.id}`}
            label={labels.term}
            inputMode="numeric"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="—"
          />
        </div>
        <Button type="submit" variant="outline" disabled={mut.isPending}>
          {t('accounts.settings.save')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-negative">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm text-positive">
          {saved}
        </p>
      )}
    </form>
  );
}

/**
 * What the three terms are called, in the words the property dialog already asks for them
 * in.
 *
 * Read from that screen's own namespace rather than copied into this one: a reader who
 * typed "Montant emprunté" over there meets the same three words here, and the day one is
 * renamed both doors follow. It is the argument `openingDateWord` makes for the date one
 * card up, applied to the fields beside it.
 */
function useTermLabels() {
  const { t } = useTranslation('realEstate');
  return { principal: t('edit.principal'), rate: t('edit.rate'), term: t('edit.term') };
}
