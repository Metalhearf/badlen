import { Module } from '@nestjs/common';
import { IntegrationsModule } from '../integrations/integrations.module';
import { CryptoWalletsService } from './crypto-wallets.service';
import { CryptoWalletsController } from './crypto-wallets.controller';

@Module({
  imports: [IntegrationsModule],
  controllers: [CryptoWalletsController],
  providers: [CryptoWalletsService],
})
export class CryptoWalletsModule {}
