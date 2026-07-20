import { Body, Controller, Post } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { CryptoWalletsService } from './crypto-wallets.service';
import { PreviewDto } from './dto';

@Controller('crypto')
export class CryptoWalletsController {
  constructor(private readonly service: CryptoWalletsService) {}

  /** Live valuation of the given addresses, without saving anything. */
  @Post('preview')
  preview(@CurrentUser() user: AuthUser, @Body() dto: PreviewDto) {
    return this.service.preview(user.id, { btc: dto.btc, eth: dto.eth });
  }
}
