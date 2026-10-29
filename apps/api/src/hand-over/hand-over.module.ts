import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { AuthModule } from '../auth/auth.module';
import { DataIoModule } from '../data-io/data-io.module';
import { RelayService } from './relay.service';
import { HandOverService } from './hand-over.service';
import { HandOverController } from './hand-over.controller';

@Module({
  imports: [AccountsModule, AuthModule, DataIoModule],
  controllers: [HandOverController],
  providers: [HandOverService, RelayService],
})
export class HandOverModule {}
