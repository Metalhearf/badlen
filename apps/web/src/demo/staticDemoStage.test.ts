import { describe, expect, it } from 'vitest';
import { nextStage } from './staticDemo';

// A worker that fails to load its API reports `failed` mid-download, then keeps sending steps;
// the demo showed 93 % forever instead of the error screen.
describe('nextStage', () => {
  it('keeps a failure over the steps the worker sends after it', () => {
    expect(nextStage('failed', 'preparing')).toBe('failed');
    expect(nextStage('failed', 'database')).toBe('failed');
  });
  it('otherwise follows the worker', () => {
    expect(nextStage('started', 'preparing')).toBe('preparing');
    expect(nextStage('database', 'failed')).toBe('failed');
  });
});
