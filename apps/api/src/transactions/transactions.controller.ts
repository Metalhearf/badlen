import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { ArrayUniqueBy } from '../common/array-input';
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

class ProposalChoiceDto {
  @IsString(says('transaction.idNotText'))
  id!: string;

  @IsString(says('transaction.stampNotText'))
  stamp!: string;

  /** Absent keeps the category the preview proposed. */
  @IsOptional()
  @IsString(says('transaction.categoryIdNotText'))
  categoryId?: string;
}

export class PreviewAutoCategorizeQueryDto {
  /** A rule just written: the operations it matches that are filed elsewhere, to refile. */
  @IsOptional()
  @IsString(says('rule.idNotText'))
  refileRule?: string;
}

class ApplyAutoCategorizeDto {
  /** The choices are operations already filed, moved to another category. */
  @IsOptional()
  @IsBoolean(says('transaction.refileNotBoolean'))
  refile?: boolean;

  @IsArray(says('transaction.choicesNotArray'))
  // Each operation once, or `stale` would count the repeat as a row that changed.
  @ArrayUniqueBy((c: ProposalChoiceDto | null) => c?.id, says('transaction.choicesRepeated'))
  @ArrayMaxSize(50_000, saysLimit('transaction.choicesTooMany'))
  @ValidateNested({ each: true, ...says('transaction.choiceNotObject') })
  @Type(() => ProposalChoiceDto)
  choices!: ProposalChoiceDto[];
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

  /** What `auto-categorize` would file, written nowhere, for the reader to review first. */
  @Get('auto-categorize/preview')
  previewAutoCategorize(
    @CurrentUser() user: AuthUser,
    @Query() query: PreviewAutoCategorizeQueryDto,
  ) {
    return this.transactions.previewAutoCategorize(user.id, currentLocale(), query.refileRule);
  }

  @Post('auto-categorize/apply')
  applyAutoCategorize(@CurrentUser() user: AuthUser, @Body() dto: ApplyAutoCategorizeDto) {
    return this.transactions.applyAutoCategorize(
      user.id,
      dto.choices,
      currentLocale(),
      dto.refile ?? false,
    );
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
