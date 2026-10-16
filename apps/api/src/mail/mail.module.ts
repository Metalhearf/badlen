import { Global, Module } from '@nestjs/common';
import { MailService } from './mail.service';

// Global for the same reason SettingsModule is: AuthModule sends the one message and
// AdminModule configures and tries the server.
@Global()
@Module({
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
