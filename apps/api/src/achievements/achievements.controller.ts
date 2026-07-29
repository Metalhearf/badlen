import { Body, Controller, Delete, Get, Post } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { AchievementsService } from './achievements.service';

class SignalDto {
  @IsString()
  @MaxLength(60)
  key!: string;
}

class SeenDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(60)
  @IsString({ each: true })
  keys?: string[];
}

@Controller('achievements')
export class AchievementsController {
  constructor(private readonly achievements: AchievementsService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.achievements.build(user.id);
  }

  /** Reports a fact only the browser can observe (see registry.ts). */
  @Post('signal')
  async signal(@CurrentUser() user: AuthUser, @Body() body: SignalDto) {
    await this.achievements.record(user.id, body.key);
    return { ok: true };
  }

  @Post('seen')
  async seen(@CurrentUser() user: AuthUser, @Body() body: SeenDto) {
    await this.achievements.markSeen(user.id, body.keys);
    return { ok: true };
  }

  /** Starts the path over. Only the reported facts are actually forgotten: every
   * criterion read from the user's own data is earned again on the next read, so
   * this can never leave someone stuck on a step they cannot redo. */
  @Delete()
  async reset(@CurrentUser() user: AuthUser) {
    return this.achievements.reset(user.id);
  }
}
