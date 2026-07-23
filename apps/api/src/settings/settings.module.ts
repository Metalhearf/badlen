import { Global, Module } from '@nestjs/common';
import { SettingsService } from './settings.service';

// Global so both AuthModule (registration gate) and AdminModule can inject it.
@Global()
@Module({
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}
