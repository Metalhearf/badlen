import { beforeEach } from 'vitest';
import { resetDoubles } from './src/test/doubles/registry';

// Runs before every test, and before any hook a test file registers, so a file's own
// `beforeEach` still has the last word on how its double should answer. See
// src/test/doubles/registry.ts for why a shared double needs this at all.
beforeEach(resetDoubles);
