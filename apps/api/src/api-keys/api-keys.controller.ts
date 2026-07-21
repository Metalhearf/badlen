import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { ApiKeysService } from './api-keys.service';
import { CreateApiKeyDto } from './dto';

/**
 * Management of programmatic API keys. JWT-authed (falls under the global
 * JwtAuthGuard), so only a logged-in session can mint or revoke keys.
 */
@Controller('api-keys')
export class ApiKeysController {
  constructor(private readonly apiKeys: ApiKeysService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.apiKeys.list(user.id);
  }

  @Post()
  // Returns the raw key exactly once; the client must copy it immediately.
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateApiKeyDto) {
    return this.apiKeys.create(user.id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  async revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.apiKeys.revoke(user.id, id);
  }
}
