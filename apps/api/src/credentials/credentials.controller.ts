import { Body, Controller, Delete, Get, Param, Put } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { CredentialsService } from './credentials.service';
import { SetCredentialDto } from './dto';

@Controller('credentials')
export class CredentialsController {
  constructor(private readonly credentials: CredentialsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.credentials.list(user.id);
  }

  @Put(':provider')
  async set(
    @CurrentUser() user: AuthUser,
    @Param('provider') provider: string,
    @Body() dto: SetCredentialDto,
  ) {
    await this.credentials.set(user.id, provider, dto.value, dto.label);
    return { ok: true };
  }

  @Delete(':provider')
  async remove(@CurrentUser() user: AuthUser, @Param('provider') provider: string) {
    await this.credentials.remove(user.id, provider);
    return { ok: true };
  }
}
