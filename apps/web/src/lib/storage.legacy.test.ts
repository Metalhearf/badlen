import { beforeEach, describe, expect, it } from 'vitest';
import { adoptLegacyKeys } from './storage';

describe('adoptLegacyKeys', () => {
  beforeEach(() => localStorage.clear());

  it('moves a value typed under a French key to its new name, once', () => {
    localStorage.setItem('badlen:outils:salaire:brutMensuel', '4200');
    localStorage.setItem('badlen:outils:ci:years', '30');

    adoptLegacyKeys();

    expect(localStorage.getItem('badlen:tools:salary:monthlyGross')).toBe('4200');
    expect(localStorage.getItem('badlen:tools:ci:years')).toBe('30');
    expect(localStorage.getItem('badlen:outils:salaire:brutMensuel')).toBeNull();
    expect(localStorage.getItem('badlen:outils:ci:years')).toBeNull();
  });

  it('keeps a value already stored under the new key', () => {
    localStorage.setItem('badlen:outils:pret:amount', '1');
    localStorage.setItem('badlen:tools:loan:amount', '2');

    adoptLegacyKeys();

    expect(localStorage.getItem('badlen:tools:loan:amount')).toBe('2');
    expect(localStorage.getItem('badlen:outils:pret:amount')).toBeNull();
  });
});
