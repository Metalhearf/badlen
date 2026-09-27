/** Which optional columns are drawn, how many there are, and what they ask for in width. */
export interface Columns {
  account: boolean;
  category: boolean;
  lot: boolean;
  perf: boolean;
  /** The column a balance step is answered in. See COLUMN_REM.qualify. */
  balance: boolean;
  /**
   * Whether anything here can be corrected at all. A perimeter of balance steps alone --
   * a livret, a crowdlending account, stores none of its rows, so every cell of the
   * gestures column would be empty under a header promising two of them.
   */
  actions: boolean;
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
  category: 8,
  account: 7,
  quantity: 5.5,
  unitPrice: 6,
  amount: 7,
  perf: 5,
  actions: 5.5,
  /**
   * The column the reader answers a balance step in: two words side by side under a
   * header that asks the question they answer.
   *
   * Wider than the two words need, because the header is a sentence and not a noun. That
   * is the point of it: these words are the one control on the page whose whole job is to
   * ask which of two things happened, and written as a bare pair in the column of the
   * pencils they read as a label on the row. A question written once at the top of the
   * column says what no styling of a button says on its own.
   */
  qualify: 11,
};

export function presentColumns({
  account,
  category,
  lot,
  perf,
  balance,
  actions,
}: {
  account: boolean;
  category: boolean;
  lot: boolean;
  perf: boolean;
  balance: boolean;
  actions: boolean;
}): Columns {
  const rem =
    COLUMN_REM.date +
    COLUMN_REM.label +
    COLUMN_REM.amount +
    (actions ? COLUMN_REM.actions : 0) +
    (category ? COLUMN_REM.category : 0) +
    (account ? COLUMN_REM.account : 0) +
    (lot ? COLUMN_REM.quantity + COLUMN_REM.unitPrice : 0) +
    (perf ? COLUMN_REM.perf : 0) +
    (balance ? COLUMN_REM.qualify : 0);
  return {
    account,
    category,
    lot,
    perf,
    balance,
    actions,
    count:
      3 +
      (category ? 1 : 0) +
      (account ? 1 : 0) +
      (lot ? 2 : 0) +
      (perf ? 1 : 0) +
      (balance ? 1 : 0) +
      (actions ? 1 : 0),
    minWidth: rem * 16,
  };
}
