import { Module } from '@nestjs/common';
import { DemoSeedService } from './demo-seed.service';

@Module({
  providers: [DemoSeedService],
  // AdminModule seeds on demand when an admin turns demo mode on.
  exports: [DemoSeedService],
})
export class DemoModule {}
