import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { HandOverService } from './hand-over.service';
import { HandOverController } from './hand-over.controller';

@Module({
  imports: [AccountsModule],
  controllers: [HandOverController],
  providers: [HandOverService],
})
export class HandOverModule {}
