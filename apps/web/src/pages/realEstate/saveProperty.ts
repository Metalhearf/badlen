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
 * Store a property, creating it first when there is none yet, and keep its loan in
 * step: after writing the loan's terms, the outstanding balance is re-read from the
 * recomputed amortization and written back, so net worth (which reads the manual
 * balance) matches the figure the page displays.
 */
export async function saveProperty(existing: PropertyRow | null, d: PropertyDraft): Promise<void> {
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
    // Optional mortgage: create a loan account linked to the new property, then
    // anchor its outstanding balance to the computed amortization schedule.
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
      await syncLoanBalance(loanAcc.id, created.id);
    }
    return;
  }

  // The loan first, because it is the refusal this form actually meets: emptying one of
  // the three parts of its schedule while a debt is still owed on the property it funds
  // comes back a 400, and that is a gesture the dialog offers. Sent last, the refusal
  // reached the reader over a renamed property and a new value already written -- an error
  // above two changes that did land. Sent first, nothing is written when it falls. It does
  // not make the rest unrefusable -- the property PATCH carries a bounded address, and the
  // balance POST a bounded amount -- only the common case ordered so the reader is not
  // left half saved. The dates are the refusal this order could not have fixed, since the
  // property PATCH carries one of them: the dialog checks both before calling in here, so
  // neither can answer a write that already landed.
  // The nominal path is unchanged: `syncLoanBalance` reads only the outstanding balance,
  // which does not depend on the property's own value.
  if (existing.loan) {
    await api.patch(`/accounts/${existing.loan.accountId}`, {
      openedAt: d.loan.start,
      ...terms,
    });
    await syncLoanBalance(existing.loan.accountId, existing.accountId);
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
}

/** Write the amortization's outstanding balance onto the loan account. */
async function syncLoanBalance(loanAccountId: string, propertyAccountId: string): Promise<void> {
  const fresh = await api.get<RealEstateResponse>('/real-estate');
  const freshLoan =
    fresh.properties.find((x) => x.accountId === propertyAccountId)?.loan ??
    fresh.loans.find((l) => l.accountId === loanAccountId);
  if (freshLoan) {
    await api.post(`/accounts/${loanAccountId}/balance`, {
      balance: toDecimalString(freshLoan.remainingBalance, 2),
    });
  }
}
