import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { AchievementsModule } from '../achievements/achievements.module';
import { AuthModule } from '../auth/auth.module';
import { BackupCryptoService } from '../crypto/backup-crypto.service';
import { DataIoService } from './data-io.service';
import { DataIoController } from './data-io.controller';
import { WipeService } from './wipe.service';

@Module({
  // AuthModule for the second factor the erasure asks for: the same check the account
  // deletion runs, borrowed rather than reimplemented beside it. AccountsModule for the
  // point a restore takes.
  imports: [AccountsModule, AchievementsModule, AuthModule],
  controllers: [DataIoController],
  providers: [DataIoService, WipeService, BackupCryptoService],
  // For the relay, which seals the same export under the opening code.
  exports: [DataIoService],
})
export class DataIoModule {}
