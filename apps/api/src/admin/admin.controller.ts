import { Body, Controller, Delete, Get, Param, Put, UseGuards } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { AdminService } from './admin.service';
import { AdminGuard } from './admin.guard';
import { RegistrationSettingDto } from './dto';

/** Admin-only surface (role === 'admin'), on top of the global JWT auth. */
@UseGuards(AdminGuard)
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('users')
  users() {
    return this.admin.listUsers();
  }

  @Delete('users/:id')
  async deleteUser(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.admin.deleteUser(user.id, id);
    return { ok: true };
  }

  @Get('settings')
  settings() {
    return this.admin.getSettings();
  }

  @Put('settings')
  setSettings(@Body() dto: RegistrationSettingDto) {
    return this.admin.setRegistration(dto.registrationEnabled);
  }
}
