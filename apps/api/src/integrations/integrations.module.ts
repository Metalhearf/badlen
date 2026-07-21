import { Module } from '@nestjs/common';
import { BtcService } from './btc.service';
import { EthService } from './eth.service';
import { PriceService } from './price.service';
import { OpenFigiService } from './openfigi.service';
import { EtfPriceService } from './etf-price.service';

@Module({
  providers: [BtcService, EthService, PriceService, OpenFigiService, EtfPriceService],
  exports: [BtcService, EthService, PriceService, OpenFigiService, EtfPriceService],
})
export class IntegrationsModule {}
