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

  // Create mode: POST a bare real-estate account, then PATCH the rich sheet
  // (CreateAccountDto only takes name/type/institution/address) and set the value.
  if (!existing) {
    const created = await api.post<{ id: string }>('/accounts', {
      name: d.name,
      type: 'real_estate',
      institution: d.institution || undefined,
      address: d.address || undefined,
    });
    await api.patch(`/accounts/${created.id}`, {
      openedAt: d.openedAt || undefined,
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
      });
      await api.patch(`/accounts/${loanAcc.id}`, {
        openedAt: d.loan.start || undefined,
        ...terms,
        linkedAccountId: created.id,
      });
      await syncLoanBalance(loanAcc.id, created.id);
    }
    return;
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
  if (existing.loan) {
    await api.patch(`/accounts/${existing.loan.accountId}`, {
      openedAt: d.loan.start,
      ...terms,
    });
    await syncLoanBalance(existing.loan.accountId, existing.accountId);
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
