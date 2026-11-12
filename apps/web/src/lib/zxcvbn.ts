import { ZxcvbnFactory } from '@zxcvbn-ts/core';
import { adjacencyGraphs, dictionary as commonWords } from '@zxcvbn-ts/language-common';
import { dictionary as frenchWords } from '@zxcvbn-ts/language-fr';

// Only ever imported dynamically: the dictionaries are a chunk of their own (vite.config.ts).
const checker = new ZxcvbnFactory({
  dictionary: { ...commonWords, ...frenchWords },
  graphs: adjacencyGraphs,
});

/** The score the server's account password check reads, 0 to 4. */
export const scorePassphrase = (passphrase: string) => checker.check(passphrase).score;
