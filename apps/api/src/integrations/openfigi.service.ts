import { Injectable, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { fetchJson } from './http';
import type { AppConfig } from '../config/configuration';
import { msgWith } from '../common/errors';

interface FigiResult {
  ticker?: string;
  exchCode?: string;
  securityType?: string;
  name?: string;
}

export interface ResolvedIsin {
  /** Yahoo Finance symbol, e.g. "CW8.PA". */
  yahooSymbol: string;
  ticker: string;
  name: string;
  exchCode: string;
}

// OpenFIGI exchange codes -> Yahoo Finance suffixes. Preference order below favours Euronext Paris.
const EXCH_SUFFIX: Record<string, string> = {
  FP: '.PA', // Euronext Paris
  NA: '.AS', // Amsterdam
  BB: '.BR', // Brussels
  PL: '.LS', // Lisbon
  IM: '.MI', // Milan
  GY: '.DE', // Xetra
  GR: '.DE',
  GF: '.F', // Frankfurt
  SM: '.MC', // Madrid
  LN: '.L', // London
  US: '', // US composite
  UN: '',
  UW: '',
  UQ: '',
};
const PREFERENCE = [
  'FP',
  'NA',
  'BB',
  'PL',
  'IM',
  'GY',
  'GR',
  'GF',
  'SM',
  'LN',
  'US',
  'UN',
  'UW',
  'UQ',
];
const ISIN_RE = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

/** The name this source answers under, in logs and in what the reader is told. */
const OPENFIGI = 'OpenFIGI';

/** Resolves an ISIN to a Yahoo Finance symbol via OpenFIGI v3 (mapping cached by callers). */
@Injectable()
export class OpenFigiService {
  private readonly apiKey?: string;

  constructor(config: ConfigService<AppConfig, true>) {
    this.apiKey = config.get('OPENFIGI_API_KEY', { infer: true });
  }

  async resolveIsin(isin: string): Promise<ResolvedIsin> {
    const clean = isin.trim().toUpperCase();
    if (!ISIN_RE.test(clean)) throw new BadRequestException(msgWith('asset.invalidIsin', isin));

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) headers['X-OPENFIGI-APIKEY'] = this.apiKey;

    const body = await fetchJson<Array<{ data?: FigiResult[] }> | null>(
      'https://api.openfigi.com/v3/mapping',
      {
        method: 'POST',
        headers,
        body: JSON.stringify([{ idType: 'ID_ISIN', idValue: clean }]),
        source: OPENFIGI,
      },
    );
    // A listing with no ticker cannot become a Yahoo symbol. It used to fall back
    // to the ISIN itself, which produced an asset Yahoo will never price and a
    // line stuck at no price forever, with nothing saying why.
    const data = (Array.isArray(body) ? (body[0]?.data ?? []) : []).filter(
      (d) => typeof d.ticker === 'string' && d.ticker.trim() !== '',
    );
    if (data.length === 0) throw new BadRequestException(msgWith('asset.noInstrument', clean));

    const chosen =
      PREFERENCE.map((code) => data.find((d) => d.exchCode === code)).find(Boolean) ?? data[0]!;
    const ticker = chosen.ticker!.trim();
    const suffix = chosen.exchCode ? (EXCH_SUFFIX[chosen.exchCode] ?? '') : '';

    return {
      yahooSymbol: `${ticker}${suffix}`,
      ticker,
      name: chosen.name ?? ticker,
      exchCode: chosen.exchCode ?? '',
    };
  }
}
