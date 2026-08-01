import { Module } from '@nestjs/common';
import { AchievementsModule } from '../achievements/achievements.module';
import { BackupCryptoService } from '../crypto/backup-crypto.service';
import { DataIoService } from './data-io.service';
import { DataIoController } from './data-io.controller';

@Module({
  imports: [AchievementsModule],
  controllers: [DataIoController],
  providers: [DataIoService, BackupCryptoService],
})
export class DataIoModule {}
