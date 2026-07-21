import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { TransactionsService } from './transactions.service';

class SetCategoryDto {
  @IsOptional()
  @IsString()
  categoryId?: string | null;
}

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

  @Post('auto-categorize')
  autoCategorize(@CurrentUser() user: AuthUser, @Body() dto: AutoCategorizeDto) {
    return this.transactions.autoCategorize(user.id, { overwrite: dto.overwrite ?? false });
  }

  @Patch(':id')
  setCategory(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SetCategoryDto) {
    return this.transactions.setCategory(user.id, id, dto.categoryId ?? null);
  }
}
