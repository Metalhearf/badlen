import { Controller, Get } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { RealEstateService } from './real-estate.service';

@Controller('real-estate')
export class RealEstateController {
  constructor(private readonly realEstate: RealEstateService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.realEstate.computeForUser(user.id);
  }
}
