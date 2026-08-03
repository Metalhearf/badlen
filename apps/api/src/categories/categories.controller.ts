import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { says, saysLimit } from '../common/dto-message';
import { CategoriesService } from './categories.service';

class CreateCategoryDto {
  @IsString(says('category.nameNotText'))
  @MinLength(1, saysLimit('category.nameTooShort'))
  @MaxLength(60, saysLimit('category.nameTooLong'))
  name!: string;

  @IsOptional()
  @IsString(says('category.parentIdNotText'))
  parentId?: string | null;
}

/** Repair a category: its name, its parent. An empty parent lifts it to the top level. */
class PatchCategoryDto {
  @IsOptional()
  @IsString(says('category.nameNotText'))
  @MinLength(1, saysLimit('category.nameTooShort'))
  @MaxLength(60, saysLimit('category.nameTooLong'))
  name?: string;

  @IsOptional()
  @IsString(says('category.parentIdNotText'))
  parentId?: string;
}

class CreateRuleDto {
  @IsString(says('rule.patternNotText'))
  @MinLength(1, saysLimit('rule.patternTooShort'))
  @MaxLength(200, saysLimit('rule.patternTooLong'))
  pattern!: string;

  @IsString(says('rule.categoryIdNotText'))
  @MinLength(1, saysLimit('rule.categoryIdTooShort'))
  categoryId!: string;

  @IsOptional()
  @IsInt(says('rule.priorityNotInteger'))
  @Min(0, saysLimit('rule.priorityTooSmall'))
  priority?: number;
}

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.categories.list(user.id);
  }

  @Get('summary')
  summary(@CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.categories.summary(user.id, from, to);
  }

  @Get('rules')
  listRules(@CurrentUser() user: AuthUser) {
    return this.categories.listRules(user.id);
  }

  @Post('rules')
  createRule(@CurrentUser() user: AuthUser, @Body() dto: CreateRuleDto) {
    return this.categories.createRule(user.id, dto.pattern, dto.categoryId, dto.priority);
  }

  @Delete('rules/:id')
  async removeRule(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.categories.removeRule(user.id, id);
    return { ok: true };
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCategoryDto) {
    return this.categories.create(user.id, dto.name, dto.parentId);
  }

  @Patch(':id')
  patch(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PatchCategoryDto) {
    return this.categories.patch(user.id, id, dto);
  }

  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.categories.remove(user.id, id);
    return { ok: true };
  }
}
