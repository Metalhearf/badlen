import { describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { allowedHosts } from './allowed-hosts';

const guard = allowedHosts('https://money.example.org', ['nas.local', 'Wealth.Example.NET']);

function answer(host: string | undefined) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  guard({ headers: host === undefined ? {} : { host } } as Request, res as never as Response, next);
  return next.mock.calls.length ? 'passed' : res.status.mock.calls[0]![0];
}

describe('the Host a request is addressed to', () => {
  it("passes PUBLIC_URL's name and those of ALLOWED_HOSTS, whatever the port or the case", () => {
    for (const host of [
      'money.example.org',
      'MONEY.example.org:443',
      'money.example.org.',
      'nas.local:8080',
      'wealth.example.net',
    ])
      expect(answer(host), host).toBe('passed');
  });

  it('passes an address and a name without a dot, which no page on the internet is served from', () => {
    for (const host of [
      '192.168.1.20:9000',
      '[::1]:8080',
      '[fd00::5]',
      'localhost:8080',
      'app:3001',
      undefined,
    ])
      expect(answer(host), host).toBe('passed');
  });

  it('refuses any other name with a 421, and logs it once', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    expect(answer('rebind.attacker.example')).toBe(421);
    expect(answer('rebind.attacker.example:8080')).toBe(421);
    expect(answer('money.example.org.attacker.example')).toBe(421);
    expect(warn.mock.calls.map(([line]) => String(line))).toEqual([
      expect.stringContaining('"rebind.attacker.example"'),
      expect.stringContaining('"money.example.org.attacker.example"'),
    ]);
    warn.mockRestore();
  });
});
