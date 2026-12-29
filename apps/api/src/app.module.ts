import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { AppThrottlerGuard, THROTTLER_OPTIONS } from './common/throttling';
import { CrossSiteWritesGuard } from './common/cross-site-writes.guard';
import { validateEnv } from './config/configuration';
import { PrismaModule } from './prisma/prisma.module';
import { CryptoModule } from './crypto/crypto.module';
import { MailModule } from './mail/mail.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { HealthController } from './health/health.controller';
import { VersionController } from './version/version.controller';
import { AccountsModule } from './accounts/accounts.module';
import { ImportModule } from './import/import.module';
import { CredentialsModule } from './credentials/credentials.module';
import { BankSyncModule } from './bank-sync/bank-sync.module';
import { CategoriesModule } from './categories/categories.module';
import { TransactionsModule } from './transactions/transactions.module';
import { MovementsModule } from './movements/movements.module';
import { InsightsModule } from './insights/insights.module';
import { BudgetModule } from './budget/budget.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { DataIoModule } from './data-io/data-io.module';
import { ApiKeysModule } from './api-keys/api-keys.module';
import { PositionsModule } from './positions/positions.module';
import { FeesModule } from './fees/fees.module';
import { ScopeAnalysisModule } from './scope-analysis/scope-analysis.module';
import { RecommendationsModule } from './recommendations/recommendations.module';
import { RealEstateModule } from './real-estate/real-estate.module';
import { ProfileModule } from './profile/profile.module';
import { HandOverModule } from './hand-over/hand-over.module';
import { ShareLinksModule } from './share-links/share-links.module';
import { GoalsModule } from './goals/goals.module';
import { TimelineModule } from './timeline/timeline.module';
import { DemoModule } from './demo/demo.module';
import { SettingsModule } from './settings/settings.module';
import { AdminModule } from './admin/admin.module';
import { CourseModule } from './course/course.module';
import { AchievementsModule } from './achievements/achievements.module';
import { NotificationsModule } from './notifications/notifications.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ScheduleModule.forRoot(),
    // The generous global budget, kept as-is so ordinary reads never hit a wall. It is
    // counted per route and per caller address, not 300 requests across the whole API:
    // @nestjs/throttler keys its counter on the handler as well as the address, so two
    // routes never eat into each other's budget. Two tighter tiers override it, applied
    // route by route: ten a minute on the ten routes that check a password, a 2FA
    // code, a recovery code or a backup passphrase (seven in auth.controller.ts, plus the
    // erasure, the export and the restore in data-io.controller.ts), and ten a quarter of an hour on the
    // four that make, reset or confirm an account, only one of which checks a secret. All
    // three tiers, and why there is no per-account lockout, live in common/throttling.
    ThrottlerModule.forRoot(THROTTLER_OPTIONS),
    PrismaModule,
    CryptoModule,
    MailModule,
    AuthModule,
    AccountsModule,
    ImportModule,
    CredentialsModule,
    BankSyncModule,
    CategoriesModule,
    TransactionsModule,
    MovementsModule,
    InsightsModule,
    BudgetModule,
    AnalyticsModule,
    DataIoModule,
    ApiKeysModule,
    PositionsModule,
    FeesModule,
    ScopeAnalysisModule,
    RecommendationsModule,
    RealEstateModule,
    ProfileModule,
    HandOverModule,
    ShareLinksModule,
    GoalsModule,
    TimelineModule,
    DemoModule,
    SettingsModule,
    AdminModule,
    CourseModule,
    AchievementsModule,
    NotificationsModule,
  ],
  controllers: [HealthController, VersionController],
  providers: [
    // Rate limit runs first, then the refusal of cross-site writes, then auth.
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    { provide: APP_GUARD, useClass: CrossSiteWritesGuard },
    // Auth required by default; opt out per-route with @Public().
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule {}
