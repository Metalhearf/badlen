import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { RealEstateModule } from '../real-estate/real-estate.module';
import { ProfileService } from './profile.service';
import { ProfileController } from './profile.controller';

@Module({
  imports: [AccountsModule, RealEstateModule],
  controllers: [ProfileController],
  providers: [ProfileService],
})
export class ProfileModule {}
