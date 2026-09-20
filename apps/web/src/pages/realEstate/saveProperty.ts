import { toDecimalString } from '@badlen/shared';
import { api } from '../../lib/api';
import { decimalInput } from '../../lib/decimal';
import {
  parseDecimal,
  type PropertyRow,
  type RealEstateDetails,
  type RealEstateResponse,
} from '../../lib/realEstate';

/** A property as the edit form holds it: numbers still as typed, blank for unset. */
export interface PropertyDraft {
  name: string;
  institution: string;
  kind: string;
  value: string;
  openedAt: string;
  area: string;
  builtYear: string;
  address: string;
  details: RealEstateDetails;
  // SCPI keeps the account columns and the sheet out of an update: it is a holding,
  // it has no surface and no address.
  isScpi: boolean;
  loan: { principal: string; rate: string; term: string; start: string };
  // Name the loan account takes when a new property comes with a mortgage.
  loanName: string;
}

/**
 * Store a property, creating it first when there is none yet.
 *
 * WHAT THIS NO LONGER DOES is write an outstanding balance over the one on record.
 * Saving an existing property used to re-read the recomputed amortization and post it
 * onto the loan account, to keep net worth (which reads the stated balance) in step with
 * what the real-estate page displayed. That was the disagreement solved from the wrong side: the
 * balance is the reader's DATUM and the schedule a MODEL, and a reader who had repaid
 * 30 000 ahead of time found their 180 000 replaced by the model's 200 168,57 the next
 * time they corrected an address. The real-estate page reads the stated balance now
 * (`RealEstateService`), so there is nothing left to keep in step and nothing here may
 * state a balance on the reader's behalf -- except once, on a loan that has none at all;
 * see `stateOpeningBalance`.
 */
export async function saveProperty(
  existing: PropertyRow | null,
  d: PropertyDraft,
): Promise<UnstatedOpeningBalance | null> {
  // A property is the largest amount this application ever stores, and the loan
  // beside it the longest lived: both travel as the digits typed. The surface, the
  // year and the term are counts, not money, and stay numbers.
  const value = decimalInput(d.value);
  const principal = decimalInput(d.loan.principal);
  const terms = {
    loanOriginalPrincipal: principal,
    loanRatePct: decimalInput(d.loan.rate),
    loanTermMonths: parseDecimal(d.loan.term),
  };

  // Create mode: POST the account with everything the creation route takes -- the date
  // included -- then PATCH the rich sheet it does not (`CreateAccountDto`) and set the
  // value.
  //
  // The date travels with the creation and not in the PATCH that follows, on both accounts
  // written here. An acquisition day the route refuses -- a mistyped year, and the walls
  // have no tomorrow -- answered an account that already existed: an untitled property
  // with no kind, no surface and no value, the dialog still open, and a second attempt
  // left a second property. Checked once, before anything is written, nothing is left
  // behind when it falls.
  if (!existing) {
    const created = await api.post<{ id: string }>('/accounts', {
      name: d.name,
      type: 'real_estate',
      institution: d.institution || undefined,
      address: d.address || undefined,
      openedAt: d.openedAt || undefined,
    });
    await api.patch(`/accounts/${created.id}`, {
      realEstateKind: d.kind || undefined,
      areaSqm: parseDecimal(d.area),
      builtYear: parseDecimal(d.builtYear),
      details: d.details,
    });
    if (value !== undefined) {
      await api.post(`/accounts/${created.id}/balance`, { balance: value });
    }
    // Optional mortgage: create a loan account linked to the new property, then state
    // its first outstanding balance from the schedule those terms imply.
    if (principal !== undefined) {
      const loanAcc = await api.post<{ id: string }>('/accounts', {
        name: d.loanName,
        type: 'loan',
        institution: d.institution || undefined,
        openedAt: d.loan.start || undefined,
      });
      await api.patch(`/accounts/${loanAcc.id}`, {
        ...terms,
        linkedAccountId: created.id,
      });
      return stateOpeningBalance({ loanAccountId: loanAcc.id, propertyAccountId: created.id });
    }
    return null;
  }

  // The loan first, and the reason is what this form can still be refused for: the loan's
  // start day is a date this route bounds, and sent last a refusal reached the reader over
  // a renamed property and a new value already written -- an error above two changes that
  // did land. Sent first, nothing is written when it falls. It does not make the rest
  // unrefusable -- the property PATCH carries a bounded address and its own date, and the
  // balance POST a bounded amount -- only the common case ordered so the reader is not
  // left half saved. The dialog checks both dates before calling in here, so neither can
  // answer a write that already landed.
  //
  // The terms, and NOT the balance: what this loan owes is what its reader stated, and
  // this form has no field for it. See the docblock above.
  if (existing.loan) {
    await api.patch(`/accounts/${existing.loan.accountId}`, {
      openedAt: d.loan.start,
      ...terms,
    });
  }

  await api.patch(`/accounts/${existing.accountId}`, {
    name: d.name,
    institution: d.institution || undefined,
    openedAt: d.openedAt,
    ...(d.isScpi
      ? {}
      : {
          realEstateKind: d.kind,
          address: d.address,
          areaSqm: parseDecimal(d.area),
          builtYear: parseDecimal(d.builtYear),
          details: d.details,
        }),
  });
  if (value !== undefined) {
    await api.post(`/accounts/${existing.accountId}/balance`, { balance: value });
  }
  return null;
}

/**
 * The loan a save created and left owing nothing, because its first balance could not be
 * stated.
 */
export interface UnstatedOpeningBalance {
  loanAccountId: string;
  propertyAccountId: string;
}

/**
 * The first outstanding balance of a loan this dialog has just created, from the schedule.
 *
 * ON CREATION ONLY, where there is no datum to overwrite: a loan created here has none and
 * owes zero on every screen until this runs. Terms that build no schedule state nothing,
 * because inventing a figure is what the write removed from this file existed to stop.
 *
 * A failure is ANSWERED, not thrown. The property and the loan are written by then, and a
 * rejection reached the reader as "nothing was saved" over two accounts that existed --
 * from which their only move was to save again and own the property twice.
 */
export async function stateOpeningBalance(
  loan: UnstatedOpeningBalance,
): Promise<UnstatedOpeningBalance | null> {
  try {
    const fresh = await api.get<RealEstateResponse>('/real-estate');
    const freshLoan =
      fresh.properties.find((x) => x.accountId === loan.propertyAccountId)?.loan ??
      fresh.loans.find((l) => l.accountId === loan.loanAccountId);
    const modelled = freshLoan?.schedule?.modelledBalance;
    if (modelled !== undefined) {
      await api.post(`/accounts/${loan.loanAccountId}/balance`, {
        balance: toDecimalString(modelled, 2),
      });
    }
    return null;
  } catch {
    return loan;
  }
}
