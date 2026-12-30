import { Body, Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { CREDENTIAL_LIMIT, CREDENTIAL_TTL_MS } from '../common/throttling';
import { NotificationsService } from './notifications.service';
import { NotificationsDto, NotificationsTestDto } from './dto';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.notifications.get(user.id);
  }

  @Put()
  save(@CurrentUser() user: AuthUser, @Body() dto: NotificationsDto) {
    return this.notifications.save(user.id, { ...dto, events: { ...dto.events } });
  }

  /** The server calls an address a person typed, so a test is held to the secret-check rate. */
  @Throttle({ default: { limit: CREDENTIAL_LIMIT, ttl: CREDENTIAL_TTL_MS } })
  @Post('test')
  @HttpCode(204)
  async test(@CurrentUser() user: AuthUser, @Body() dto: NotificationsTestDto): Promise<void> {
    await this.notifications.test(user.id, dto.channel, dto.target);
  }
}
