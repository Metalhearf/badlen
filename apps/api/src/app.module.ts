import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { validateEnv } from './config/configuration';
import { PrismaModule } from './prisma/prisma.module';
import { CryptoModule } from './crypto/crypto.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { ReadOnlyGuard } from './auth/read-only.guard';
import { HealthController } from './health/health.controller';
import { AccountsModule } from './accounts/accounts.module';
import { ImportModule } from './import/import.module';
import { CredentialsModule } from './credentials/credentials.module';
import { CategoriesModule } from './categories/categories.module';
import { TransactionsModule } from './transactions/transactions.module';
import { InsightsModule } from './insights/insights.module';
import { BudgetModule } from './budget/budget.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { DataIoModule } from './data-io/data-io.module';
import { ApiKeysModule } from './api-keys/api-keys.module';
import { PositionsModule } from './positions/positions.module';
import { FeesModule } from './fees/fees.module';
import { RecommendationsModule } from './recommendations/recommendations.module';
import { RealEstateModule } from './real-estate/real-estate.module';
import { ProfileModule } from './profile/profile.module';
import { DemoModule } from './demo/demo.module';
import { SettingsModule } from './settings/settings.module';
import { AdminModule } from './admin/admin.module';
import { CourseModule } from './course/course.module';
import { AchievementsModule } from './achievements/achievements.module';

// Generous global rate limit for self-hosting: 300 requests per minute per IP.
const THROTTLE_TTL_MS = 60000;
const THROTTLE_LIMIT = 300;

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ScheduleModule.forRoot(),
    // Global rate limit per IP. Intentionally generous for self-hosting;
    // tighten if exposed publicly. A stricter per-route limit on login
    // (@Throttle) could be added later.
    ThrottlerModule.forRoot([{ ttl: THROTTLE_TTL_MS, limit: THROTTLE_LIMIT }]),
    PrismaModule,
    CryptoModule,
    AuthModule,
    AccountsModule,
    ImportModule,
    CredentialsModule,
    CategoriesModule,
    TransactionsModule,
    InsightsModule,
    BudgetModule,
    AnalyticsModule,
    DataIoModule,
    ApiKeysModule,
    PositionsModule,
    FeesModule,
    RecommendationsModule,
    RealEstateModule,
    ProfileModule,
    DemoModule,
    SettingsModule,
    AdminModule,
    CourseModule,
    AchievementsModule,
  ],
  controllers: [HealthController],
  providers: [
    // Rate limit runs first, then auth. Both compose as global guards.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    // Auth required by default; opt out per-route with @Public().
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    // Blocks mutations from the read-only demo account. Runs after auth.
    { provide: APP_GUARD, useClass: ReadOnlyGuard },
  ],
})
export class AppModule {}
