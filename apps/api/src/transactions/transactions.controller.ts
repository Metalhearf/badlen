import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { IsBoolean, IsOptional } from 'class-validator';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { TransactionsService } from './transactions.service';
import { CreateTransactionDto, PatchTransactionDto } from './dto';

class AutoCategorizeDto {
  @IsOptional()
  @IsBoolean()
  overwrite?: boolean;
}

@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactions: TransactionsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('accountId') accountId?: string) {
    return this.transactions.list(user.id, accountId);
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
