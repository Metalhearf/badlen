import { Body, Controller, Get, Put, StreamableFile } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { msg } from '../common/errors';
import { HandOverService } from './hand-over.service';
import { HandOverDto } from './dto';

@Controller('hand-over')
export class HandOverController {
  constructor(private readonly handOver: HandOverService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.handOver.get(user.id);
  }

  @Put()
  save(@CurrentUser() user: AuthUser, @Body() dto: HandOverDto) {
    return this.handOver.save(user.id, dto);
  }

  /** Inline, so the browser opens it where it can be printed or saved. */
  @Get('letter')
  async letter(@CurrentUser() user: AuthUser) {
    return new StreamableFile(await this.handOver.letter(user.id), {
      type: 'application/pdf',
      disposition: `inline; filename="${msg('letter.filename')}"`,
    });
  }
}
