import { Injectable, Logger } from '@nestjs/common';
import YahooFinance from 'yahoo-finance2';
import { round2 } from '@badlen/shared';
import { SOURCE_TIMEOUT_MS } from './http';

interface SectorWeight {
  key: string; // Yahoo sector key, e.g. "technology"
  pct: number; // percentage 0..100
}
interface TopHolding {
  name: string;
  pct: number; // percentage 0..100
}
export interface EtfComposition {
  sectors: SectorWeight[];
  holdings: TopHolding[];
  source: string;
}

/**
 * Fund composition (sector weightings + top holdings) from Yahoo Finance's
 * keyless quoteSummary `topHoldings` module. No API key; yahoo-finance2 handles
 * the cookie/crumb handshake. Geography is not available here (see the optional
 * keyed provider). Best-effort: returns null when Yahoo has nothing for a symbol.
 */
@Injectable()
export class EtfCompositionService {
  private readonly logger = new Logger(EtfCompositionService.name);
  private readonly yf = new YahooFinance({ suppressNotices: ['yahooSurvey'] });

  /**
   * yahoo-finance2 ships with its request timeout commented out of its defaults,
   * so a Yahoo that accepts the connection and then says nothing holds the call
   * open for as long as the socket lives. This library is reached from a page
   * load (a fund's composition) and from the nightly refresh, so both were an
   * unbounded wait. A fresh deadline per call, covering the cookie/crumb
   * handshake the library makes first.
   */
  private async withDeadline<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SOURCE_TIMEOUT_MS);
    try {
      return await run(controller.signal);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Fund ongoing charge (TER) as a percentage, from Yahoo's keyless `fundProfile`
   * module (`annualReportExpenseRatio`). Yahoo returns 0 when it has no data, so a
   * non-positive value is treated as "unknown" (null) rather than a real 0 %.
   */
  async fetchExpenseRatio(yahooSymbol: string): Promise<number | null> {
    try {
      const r = await this.withDeadline((signal) =>
        this.yf.quoteSummary(
          yahooSymbol,
          { modules: ['fundProfile'] },
          { fetchOptions: { signal } },
        ),
      );
      const er = r.fundProfile?.feesExpensesInvestment?.annualReportExpenseRatio;
      if (typeof er === 'number' && er > 0) return round2(er * 100);
      return null;
    } catch {
      return null;
    }
  }

  async fetch(yahooSymbol: string): Promise<EtfComposition | null> {
    try {
      const r = await this.withDeadline((signal) =>
        this.yf.quoteSummary(
          yahooSymbol,
          { modules: ['topHoldings'] },
          { fetchOptions: { signal } },
        ),
      );
      const th = r.topHoldings;
      if (!th) return null;
      // sectorWeightings is an array of single-key objects: [{ technology: 0.30 }, ...]
      const sectors: SectorWeight[] = (th.sectorWeightings ?? [])
        .map((row) => {
          const entry = Object.entries(row as Record<string, number>)[0];
          if (!entry) return null;
          return { key: entry[0], pct: round2(entry[1] * 100) };
        })
        .filter((s): s is SectorWeight => s !== null && s.pct > 0);
      const holdings: TopHolding[] = (th.holdings ?? [])
        .filter((h) => h.holdingName && typeof h.holdingPercent === 'number')
        .map((h) => ({
          name: h.holdingName as string,
          pct: round2((h.holdingPercent as number) * 100),
        }));
      if (sectors.length === 0 && holdings.length === 0) return null;
      return { sectors, holdings, source: 'yahoo' };
    } catch (err) {
      const msg = (err as Error).message;
      // Plain stocks and thinly covered funds have no `topHoldings` module on
      // Yahoo, which surfaces as "No fundamentals data found". That is expected,
      // not a failure, so keep it at debug; only warn on unexpected errors.
      if (/no fundamentals data found|quote not found|not found for symbol/i.test(msg)) {
        this.logger.debug(`No composition available for ${yahooSymbol}: ${msg}`);
      } else {
        this.logger.warn(`Composition fetch failed for ${yahooSymbol}: ${msg}`);
      }
      return null;
    }
  }
}
