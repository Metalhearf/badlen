import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { TimelineService } from './timeline.service';
import { LifeEventDto, SuggestionPageQueryDto } from './dto';

/** The timeline, and the events a reader states on it. Each write answers the timeline anew. */
@Controller('timeline')
export class TimelineController {
  constructor(private readonly timeline: TimelineService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.timeline.build(user.id);
  }

  @Get('suggestions')
  suggestions(@CurrentUser() user: AuthUser, @Query() query: SuggestionPageQueryDto) {
    return this.timeline.suggestionPage(user.id, query);
  }

  @Post('events')
  create(@CurrentUser() user: AuthUser, @Body() dto: LifeEventDto) {
    return this.timeline.createEvent(user.id, dto);
  }

  @Put('events/:id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: LifeEventDto) {
    return this.timeline.updateEvent(user.id, id, dto);
  }

  @Delete('events/:id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.timeline.removeEvent(user.id, id);
  }
}
