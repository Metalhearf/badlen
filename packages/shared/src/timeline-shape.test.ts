import { describe, expect, it } from 'vitest';
import { lifeEventShape } from './timeline.js';

// Security audit of 26 December 2026, low finding: a stated type named after an inherited
// property read as a table entry, whose value is not a shape.
describe('lifeEventShape', () => {
  it.each(['constructor', 'toString', '__proto__'])('%s falls back to a moment', (type) => {
    expect(lifeEventShape(type)).toBe('moment');
  });
});
