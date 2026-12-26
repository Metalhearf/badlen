import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { AuthService } from '../auth/auth.service';
import { ThrottleCredentials } from '../common/throttling';
import { ApiKeysService } from './api-keys.service';
import { CreateApiKeyDto } from './dto';

/**
 * Management of programmatic API keys. JWT-authed (falls under the global
 * JwtAuthGuard), so only a logged-in session can mint or revoke keys, and minting also
 * asks for the password and the second factor.
 */
@Controller('api-keys')
export class ApiKeysController {
  constructor(
    private readonly apiKeys: ApiKeysService,
    private readonly auth: AuthService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.apiKeys.list(user.id);
  }

  @ThrottleCredentials()
  @Post()
  // Returns the raw key exactly once; the client must copy it immediately.
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateApiKeyDto) {
    const proved = await this.auth.requireOwner(user.id, dto.password, {
      code: dto.code,
      recoveryCode: dto.recoveryCode,
    });
    return this.apiKeys.create(user.id, dto, proved.passwordHash);
  }

  @Delete(':id')
  @HttpCode(204)
  async revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.apiKeys.revoke(user.id, id);
  }
}
