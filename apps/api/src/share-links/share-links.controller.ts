import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { CurrentUser, Public, type AuthUser } from '../auth/decorators';
import { AuthService } from '../auth/auth.service';
import { ThrottleCredentials } from '../common/throttling';
import { CreateShareLinkDto, ViewShareLinkDto } from './dto';
import { ShareLinksService } from './share-links.service';

@Controller('share-links')
export class ShareLinksController {
  constructor(
    private readonly links: ShareLinksService,
    private readonly auth: AuthService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.links.list(user.id);
  }

  @ThrottleCredentials()
  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateShareLinkDto) {
    await this.auth.requirePassword(user.id, dto.password);
    return this.links.create(user.id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  async revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.links.revoke(user.id, id);
  }

  @Public()
  @ThrottleCredentials()
  @HttpCode(200)
  @Post('view')
  view(@Body() dto: ViewShareLinkDto) {
    return this.links.view(dto.token, dto.code);
  }
}
