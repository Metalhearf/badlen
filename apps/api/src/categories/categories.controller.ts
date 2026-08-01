import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { CategoriesService } from './categories.service';

class CreateCategoryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @IsOptional()
  @IsString()
  parentId?: string | null;
}

/** Repair a category: its name, its parent. An empty parent lifts it to the top level. */
class PatchCategoryDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @IsString()
  parentId?: string;
}

class CreateRuleDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  pattern!: string;

  @IsString()
  @MinLength(1)
  categoryId!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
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
