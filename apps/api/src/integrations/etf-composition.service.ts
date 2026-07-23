import { Injectable, Logger } from '@nestjs/common';
import YahooFinance from 'yahoo-finance2';

export interface SectorWeight {
  key: string; // Yahoo sector key, e.g. "technology"
  pct: number; // percentage 0..100
}
export interface TopHolding {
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

  async fetch(yahooSymbol: string): Promise<EtfComposition | null> {
    try {
      const r = await this.yf.quoteSummary(yahooSymbol, { modules: ['topHoldings'] });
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
        .map((h) => ({ name: h.holdingName as string, pct: round2((h.holdingPercent as number) * 100) }));
      if (sectors.length === 0 && holdings.length === 0) return null;
      return { sectors, holdings, source: 'yahoo' };
    } catch (err) {
      this.logger.warn(`Composition fetch failed for ${yahooSymbol}: ${(err as Error).message}`);
      return null;
    }
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
