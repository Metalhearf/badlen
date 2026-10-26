import { Controller, Get } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { TimelineService } from './timeline.service';

@Controller('timeline')
export class TimelineController {
  constructor(private readonly timeline: TimelineService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.timeline.build(user.id);
  }
}
