import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { says, saysLimit } from '../common/dto-message';
import { currentLocale } from '../common/request-locale';
import { TransactionsService } from './transactions.service';
import {
  CreateTransactionDto,
  ListTransactionsQueryDto,
  PatchTransactionDto,
  RuleSuggestionQueryDto,
} from './dto';

class AutoCategorizeDto {
  @IsOptional()
  @IsBoolean(says('transaction.overwriteNotBoolean'))
  overwrite?: boolean;

  /**
   * Narrows the run to the operations this pattern matches. Absent means the whole
   * account, which is what the Categories page button has always asked for.
   */
  @IsOptional()
  @IsString(says('rule.patternNotText'))
  @MinLength(1, saysLimit('rule.patternTooShort'))
  @MaxLength(200, saysLimit('rule.patternTooLong'))
  pattern?: string;
}

@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactions: TransactionsService) {}

  /**
   * A page of operations, and how many there are.
   *
   * The answer is an object and not a bare array, because a bare array cannot carry the
   * second number and the page then prints the first one as if it were both: 200 shown to
   * a reader holding 5304. The public route keeps its array shape, on purpose;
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
    return this.transactions.autoCategorize(user.id, {
      overwrite: dto.overwrite ?? false,
      pattern: dto.pattern,
      // A branch of the tree this account never got is created here, under the tree's
      // own name: in the language on screen, so it reads like the rest of the tree
      // rather than in French beside an English one.
      locale: currentLocale(),
    });
  }

  // A fixed path, so it has to stay above any GET this controller ever gives an
  // identifier: Nest matches in declaration order, and a parameterised GET declared
  // first would swallow the word `rule-suggestion` as an id.
  @Get('rule-suggestion')
  ruleSuggestion(@CurrentUser() user: AuthUser, @Query() query: RuleSuggestionQueryDto) {
    return this.transactions.ruleSuggestion(user.id, query);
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
