import { Body, Controller, Get, Post, Put, UseGuards } from '@nestjs/common';
import { AdminGuard } from './admin.guard';
import { QuotesService } from './quotes.service';
import { QuoteKeyDto, QuotePriceDto, QuoteSymbolDto } from './dto';
import { SnapshotsService } from '../accounts/snapshots.service';

/** "Prices and sources": the administration's view of every held security's price. */
@UseGuards(AdminGuard)
@Controller('admin/quotes')
export class QuotesController {
  constructor(
    private readonly quotes: QuotesService,
    private readonly snapshots: SnapshotsService,
  ) {}

  @Get()
  list() {
    return this.quotes.list();
  }

  /** Fetch one security's quote again; a price that came back takes its holders' points. */
  @Post('refresh')
  async refresh(@Body() dto: QuoteKeyDto) {
    for (const userId of await this.quotes.refresh(dto.key)) {
      await this.snapshots.runForUser(userId);
    }
    return { ok: true };
  }

  /** Quote an ISIN by another symbol, or by none, and fetch again. */
  @Put('symbol')
  async forceSymbol(@Body() dto: QuoteSymbolDto) {
    for (const userId of await this.quotes.forceSymbol(dto.key, dto.symbol)) {
      await this.snapshots.runForUser(userId);
    }
    return { ok: true };
  }

  /** A dated price typed by hand: every point from that day on is computed again. */
  @Post('price')
  async setPrice(@Body() dto: QuotePriceDto) {
    for (const userId of await this.quotes.setPrice(dto.key, dto.date, dto.price)) {
      await this.snapshots.rewriteFrom(userId, new Date(`${dto.date}T00:00:00.000Z`));
      await this.snapshots.runForUser(userId);
    }
    return { ok: true };
  }
}
