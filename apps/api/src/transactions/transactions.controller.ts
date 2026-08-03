import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { IsBoolean, IsOptional } from 'class-validator';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { says } from '../common/dto-message';
import { TransactionsService } from './transactions.service';
import { CreateTransactionDto, ListTransactionsQueryDto, PatchTransactionDto } from './dto';

class AutoCategorizeDto {
  @IsOptional()
  @IsBoolean(says('transaction.overwriteNotBoolean'))
  overwrite?: boolean;
}

@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactions: TransactionsService) {}

  /**
   * A page of operations, and how many there are.
   *
   * The answer is an object and no longer a bare array, because a bare array could not
   * carry the second number and the page printed the first one as if it were both: 200
   * shown to a reader holding 5304. The public route keeps its array shape, on purpose;
   * see `PublicApiController.recentTransactions`.
   */
  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListTransactionsQueryDto) {
    return this.transactions.page(user.id, query);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateTransactionDto) {
    return this.transactions.create(user.id, dto);
  }

  @Post('auto-categorize')
  autoCategorize(@CurrentUser() user: AuthUser, @Body() dto: AutoCategorizeDto) {
    return this.transactions.autoCategorize(user.id, { overwrite: dto.overwrite ?? false });
  }

  // Edits every field, the category included: the route the page has always used to
  // categorize one line is the same one the edit form posts its whole payload to.
  @Patch(':id')
  patch(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PatchTransactionDto) {
    return this.transactions.update(user.id, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.transactions.remove(user.id, id);
  }
}
