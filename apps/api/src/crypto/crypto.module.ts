import { Global, Module } from '@nestjs/common';
import { SecretCryptoService } from './secret-crypto.service';
import { SecretResealService } from './secret-reseal.service';

@Global()
@Module({
  providers: [SecretCryptoService, SecretResealService],
  exports: [SecretCryptoService],
})
export class CryptoModule {}
