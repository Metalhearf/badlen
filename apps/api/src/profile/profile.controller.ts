import { Body, Controller, Get, Put } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { ProfileService } from './profile.service';
import { SituationDto } from './dto';

@Controller('profile')
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.profile.build(user.id);
  }

  @Put()
  save(@CurrentUser() user: AuthUser, @Body() dto: SituationDto) {
    return this.profile.saveSituation(user.id, dto);
  }
}
