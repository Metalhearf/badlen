import { Module } from '@nestjs/common';
import { PositionsModule } from '../positions/positions.module';
import { ScopeAnalysisController } from './scope-analysis.controller';
import { ScopeAnalysisService } from './scope-analysis.service';

@Module({
  imports: [PositionsModule],
  controllers: [ScopeAnalysisController],
  providers: [ScopeAnalysisService],
})
export class ScopeAnalysisModule {}
