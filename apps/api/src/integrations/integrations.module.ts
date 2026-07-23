import { Module } from '@nestjs/common';
import { BtcService } from './btc.service';
import { EthService } from './eth.service';
import { PriceService } from './price.service';
import { OpenFigiService } from './openfigi.service';
import { EtfPriceService } from './etf-price.service';
import { EtfCompositionService } from './etf-composition.service';
import { AiExtractService } from './ai-extract.service';

@Module({
  providers: [
    BtcService,
    EthService,
    PriceService,
    OpenFigiService,
    EtfPriceService,
    EtfCompositionService,
    AiExtractService,
  ],
  exports: [
    BtcService,
    EthService,
    PriceService,
    OpenFigiService,
    EtfPriceService,
    EtfCompositionService,
    AiExtractService,
  ],
})
export class IntegrationsModule {}
