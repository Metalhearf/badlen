import { AXIS, TIME_AXIS } from '../../lib/chart';

/**
 * The month x-axis of the two charts that share a row, so the pair reads as one figure.
 *
 * The gap is wider than a full-width chart can afford, because half a row is little plot
 * for years of month-end points and a tick is not always the short locale format: the
 * date-format preference can set it half again as wide. Recharts measures the rendered
 * label before it thins, so one number covers both formats.
 */
export const MONTH_AXIS = { ...TIME_AXIS, ...AXIS, minTickGap: 44 } as const;
