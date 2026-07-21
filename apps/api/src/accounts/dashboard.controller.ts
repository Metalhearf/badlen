import { Controller, Get, Query } from '@nestjs/common';
import { TIME_WINDOWS, type TimeWindow } from '@badlen/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  async get(
    @CurrentUser() user: AuthUser,
    @Query('window') windowParam?: string,
    @Query('category') categoryParam?: string,
  ) {
    const window: TimeWindow = TIME_WINDOWS.includes(windowParam as TimeWindow)
      ? (windowParam as TimeWindow)
      : '1y';
    const category = categoryParam && categoryParam !== 'all' ? categoryParam : null;

    return this.dashboard.build(user.id, window, category);
  }
}
