import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { says, saysLimit } from '../common/dto-message';
import { currentLocale } from '../common/request-locale';
import { CategoriesService, PRIORITY_MAX, RULE_PATTERN_MAX } from './categories.service';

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
export class PatchCategoryDto {
  @ValidateIf((o: PatchCategoryDto) => o.name !== undefined)
  @IsString(says('category.nameNotText'))
  @MinLength(1, saysLimit('category.nameTooShort'))
  @MaxLength(60, saysLimit('category.nameTooLong'))
  name?: string;

  @IsOptional()
  @IsString(says('category.parentIdNotText'))
  parentId?: string;
}

/** Where a deleted category's operations and rules go; absent, the operations are left unfiled. */
export class RemoveCategoryQueryDto {
  @IsOptional()
  @IsString(says('category.moveToInvalid'))
  moveTo?: string;
}

export class CreateRuleDto {
  @IsString(says('rule.patternNotText'))
  @MinLength(1, saysLimit('rule.patternTooShort'))
  @MaxLength(RULE_PATTERN_MAX, saysLimit('rule.patternTooLong'))
  pattern!: string;

  @IsString(says('rule.categoryIdNotText'))
  @MinLength(1, saysLimit('rule.categoryIdTooShort'))
  categoryId!: string;

  @IsOptional()
  @IsInt(says('rule.priorityNotInteger'))
  @Min(0, saysLimit('rule.priorityTooSmall'))
  @Max(PRIORITY_MAX, saysLimit('rule.priorityTooLarge'))
  priority?: number;
}

/** Change where a rule files, or how early it is tried; its pattern is its identity. */
export class PatchRuleDto {
  @IsOptional()
  @IsString(says('rule.categoryIdNotText'))
  @MinLength(1, saysLimit('rule.categoryIdTooShort'))
  categoryId?: string;

  @IsOptional()
  @IsInt(says('rule.priorityNotInteger'))
  @Min(0, saysLimit('rule.priorityTooSmall'))
  @Max(PRIORITY_MAX, saysLimit('rule.priorityTooLarge'))
  priority?: number;
}

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  // The language reaches the seeding through here because this route is where an account
  // first gets its categories, and `currentLocale()` is the language on screen, which is
  // the one the account is reading in. `User.preferences.lang` is not that answer: it is
  // written only when the reader picks a language, and registration writes none, so a
  // brand-new English account would be seeded in French.
  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.categories.list(user.id, currentLocale());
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

  @Patch('rules/:id')
  patchRule(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PatchRuleDto) {
    return this.categories.patchRule(user.id, id, dto);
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
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query() query: RemoveCategoryQueryDto = {},
  ) {
    await this.categories.remove(user.id, id, query.moveTo || undefined);
    return { ok: true };
  }
}
