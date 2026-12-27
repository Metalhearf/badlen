import { Body, Controller, Delete, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { AdminService } from './admin.service';
import { AdminGuard } from './admin.guard';
import { AuthService } from '../auth/auth.service';
import { ThrottleCredentials } from '../common/throttling';
import { AdminProofDto, AdminSettingsDto, UserRoleDto } from './dto';
import { SmtpSettingsDto } from '../mail/dto';

/** Admin-only surface (role === 'admin'), on top of the global JWT auth. */
@UseGuards(AdminGuard)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly auth: AuthService,
  ) {}

  @Get('users')
  users() {
    return this.admin.listUsers();
  }

  @ThrottleCredentials()
  @Delete('users/:id')
  async deleteUser(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: AdminProofDto,
  ) {
    // The same proof self-deletion asks for: a session alone must not erase a reader.
    await this.auth.requireOwner(user.id, dto.password, dto);
    await this.admin.deleteUser(user.id, id);
    return { ok: true };
  }

  @ThrottleCredentials()
  @Put('users/:id/role')
  async setRole(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UserRoleDto) {
    await this.auth.requireOwner(user.id, dto.password, dto);
    await this.admin.setRole(user.id, id, dto.role);
    return { ok: true };
  }

  @Get('settings')
  settings() {
    return this.admin.getSettings();
  }

  @Put('settings')
  setSettings(@Body() dto: AdminSettingsDto) {
    return this.admin.setSettings(dto);
  }

  @Put('smtp')
  setSmtp(@Body() dto: SmtpSettingsDto) {
    return this.admin.setSmtp(dto);
  }

  /** Forgets the saved configuration, leaving whatever the environment proposes. */
  @Delete('smtp')
  clearSmtp() {
    return this.admin.clearSmtp();
  }

  /** Sends one message to the administrator asking, and answers with the refusal if any. */
  @Post('smtp/test')
  testSmtp(@CurrentUser() user: AuthUser) {
    return this.admin.testSmtp(user.id);
  }
}
