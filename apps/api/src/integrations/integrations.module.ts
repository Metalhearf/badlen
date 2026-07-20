import { Module } from '@nestjs/common';
import { BtcService } from './btc.service';
import { EthService } from './eth.service';
import { PriceService } from './price.service';

@Module({
  providers: [BtcService, EthService, PriceService],
  exports: [BtcService, EthService, PriceService],
})
export class IntegrationsModule {}
