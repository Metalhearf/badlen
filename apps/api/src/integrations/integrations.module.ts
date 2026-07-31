import { Module } from '@nestjs/common';
import { BtcService } from './btc.service';
import { EthService } from './eth.service';
import { PriceService } from './price.service';
import { OpenFigiService } from './openfigi.service';
import { EtfPriceService } from './etf-price.service';
import { EtfCompositionService } from './etf-composition.service';

@Module({
  providers: [
    BtcService,
    EthService,
    PriceService,
    OpenFigiService,
    EtfPriceService,
    EtfCompositionService,
  ],
  exports: [
    BtcService,
    EthService,
    PriceService,
    OpenFigiService,
    EtfPriceService,
    EtfCompositionService,
  ],
})
export class IntegrationsModule {}
