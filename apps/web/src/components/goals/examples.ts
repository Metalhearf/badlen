import type { GoalIcon } from './goalIcons';

/**
 * The three goals offered to a reader who has none, with the mark each one wears.
 *
 * They prefill the ordinary form rather than creating anything: an example that wrote a
 * row straight into the database would give a reader a goal with a target of nothing,
 * which is the one shape this page has nothing useful to say about. The key names the
 * locale string, so the wording is translated and the mark is not.
 */
export const EXAMPLE_GOALS: { key: string; icon: GoalIcon }[] = [
  { key: 'deposit', icon: 'House' },
  { key: 'car', icon: 'Car' },
  { key: 'holiday', icon: 'Umbrella' },
];
