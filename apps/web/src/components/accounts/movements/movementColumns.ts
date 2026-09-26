/** Which optional columns are drawn, how many there are, and what they ask for in width. */
export interface Columns {
  account: boolean;
  lot: boolean;
  perf: boolean;
  /** Not a column of its own: what the last column has to hold room for. See COLUMN_REM. */
  balance: boolean;
  count: number;
  minWidth: number;
}

/**
 * The width each column asks for, in rem, and therefore the width the table asks for.
 *
 * A fixed minimum would be wrong at both ends. Sized for the eight columns a mixed category
 * draws, a current account of four columns would fall to the phone shape on a laptop it has
 * room on; sized for four, a PEA would keep a table that scrolls sideways with its amount
 * out of sight, which is the defect this threshold exists against. So it is the sum of
 * what is actually on screen, and it moves when the perimeter does.
 */
const COLUMN_REM = {
  date: 5.5,
  label: 12,
  account: 7,
  quantity: 5.5,
  unitPrice: 6,
  amount: 7,
  perf: 5,
  actions: 5.5,
  /**
   * What the last column asks for on top of its two icons when the perimeter holds a
   * balance step: two words a reader clicks, side by side. They are words and not icons
   * because there is no drawing of "interest" that a reader recognises without being
   * taught it, and this is the one control on the page whose whole job is to say which
   * of two things happened.
   */
  qualify: 9,
};

export function presentColumns({
  account,
  lot,
  perf,
  balance,
}: {
  account: boolean;
  lot: boolean;
  perf: boolean;
  balance: boolean;
}): Columns {
  const rem =
    COLUMN_REM.date +
    COLUMN_REM.label +
    COLUMN_REM.amount +
    COLUMN_REM.actions +
    (account ? COLUMN_REM.account : 0) +
    (lot ? COLUMN_REM.quantity + COLUMN_REM.unitPrice : 0) +
    (perf ? COLUMN_REM.perf : 0) +
    (balance ? COLUMN_REM.qualify : 0);
  return {
    account,
    lot,
    perf,
    balance,
    count: 4 + (account ? 1 : 0) + (lot ? 2 : 0) + (perf ? 1 : 0),
    minWidth: rem * 16,
  };
}
