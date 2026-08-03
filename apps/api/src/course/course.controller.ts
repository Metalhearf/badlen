import { Body, Controller, Delete, Get, Put } from '@nestjs/common';
import { IsObject, IsOptional } from 'class-validator';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { says } from '../common/dto-message';
import { CourseService } from './course.service';

// The two maps are shaped by the course itself (chapter slugs, section indexes),
// so they are validated as free-form objects here and sanitized in the service.
export class PutProgressDto {
  @IsOptional()
  @IsObject(says('course.readNotObject'))
  read?: Record<string, unknown>;

  @IsOptional()
  @IsObject(says('course.quizNotObject'))
  quiz?: Record<string, unknown>;
}

@Controller('course')
export class CourseController {
  constructor(private readonly course: CourseService) {}

  @Get('progress')
  get(@CurrentUser() user: AuthUser) {
    return this.course.get(user.id);
  }

  @Put('progress')
  put(@CurrentUser() user: AuthUser, @Body() body: PutProgressDto) {
    return this.course.put(user.id, body);
  }

  /** Clears the ticked sections and the quiz answers. */
  @Delete('progress')
  reset(@CurrentUser() user: AuthUser) {
    return this.course.reset(user.id);
  }
}
