import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_GUARD } from '@nestjs/core';
import { validateEnv } from './config/configuration';
import { PrismaModule } from './prisma/prisma.module';
import { CryptoModule } from './crypto/crypto.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { HealthController } from './health/health.controller';
import { CryptoWalletsModule } from './crypto-wallets/crypto-wallets.module';
import { AccountsModule } from './accounts/accounts.module';
import { ImportModule } from './import/import.module';
import { CredentialsModule } from './credentials/credentials.module';
import { CategoriesModule } from './categories/categories.module';
import { TransactionsModule } from './transactions/transactions.module';
import { InsightsModule } from './insights/insights.module';
import { DataIoModule } from './data-io/data-io.module';
import { ApiKeysModule } from './api-keys/api-keys.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ScheduleModule.forRoot(),
    PrismaModule,
    CryptoModule,
    AuthModule,
    CryptoWalletsModule,
    AccountsModule,
    ImportModule,
    CredentialsModule,
    CategoriesModule,
    TransactionsModule,
    InsightsModule,
    DataIoModule,
    ApiKeysModule,
  ],
  controllers: [HealthController],
  providers: [
    // Auth required by default; opt out per-route with @Public().
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule {}
