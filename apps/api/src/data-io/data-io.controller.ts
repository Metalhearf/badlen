import { BadRequestException, Body, Controller, Delete, Get, Post, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { AuthService } from '../auth/auth.service';
import { ThrottleCredentials } from '../common/throttling';
import { AchievementsService } from '../achievements/achievements.service';
import { msgWith } from '../common/errors';
import { SnapshotsService } from '../accounts/snapshots.service';
import { DataIoService, EXPORT_SCOPES, type ImportBody, type ExportScope } from './data-io.service';
import { WipeService, type WipeReport } from './wipe.service';
import { ExportRequestDto, WipeFinancialDataDto } from './dto';

@Controller('data')
export class DataIoController {
  constructor(
    private readonly dataIo: DataIoService,
    private readonly wipe: WipeService,
    private readonly achievements: AchievementsService,
    private readonly snapshots: SnapshotsService,
    private readonly auth: AuthService,
  ) {}

  /**
   * Defaults to `full`; the restricted scope is asked for by name. A typed scope this
   * route cannot honour is refused rather than widened: a misspelt `personal` would come
   * back indistinguishable from a deliberate `full`. An empty `?scope=` reads as absent.
   */
  @Get('export')
  async export(@CurrentUser() user: AuthUser, @Query('scope') scope?: string) {
    const s = scopeAsked(scope);
    const data = await this.dataIo.export(user.id, s);
    await this.achievements.record(user.id, 'data_exported');
    return data;
  }

  /**
   * The same export with a body, so a passphrase stays out of the access log and the
   * browser history. `dto.scope` is already accepted by ExportRequestDto's `@IsIn`.
   */
  @ThrottleCredentials()
  @Post('export')
  async exportWithPassphrase(@CurrentUser() user: AuthUser, @Body() dto: ExportRequestDto) {
    if (dto.passphrase) {
      await this.auth.requireOwner(user.id, dto.password ?? '', {
        code: dto.code,
        recoveryCode: dto.recoveryCode,
      });
    }
    const s: ExportScope = dto.scope ?? 'full';
    const data = await this.dataIo.exportFile(user.id, s, dto.passphrase);
    await this.achievements.record(user.id, 'data_exported');
    return data;
  }

  /**
   * Restore a file, typed as a file to read: the version is checked first, and an unknown
   * one is a 400 rather than a partial restore. A sealed envelope needs `passphrase`
   * beside it in the request. The answer names every table written and everything
   * declined, with the reason.
   *
   * It takes a point of the curve so a `personal` file is not an empty chart until the
   * nightly job. That point is a line of the report, never the status code: a reader told
   * their restore failed would run it a second time.
   */
  // A sealed file is opened with a passphrase, checked as costly as a password.
  @ThrottleCredentials()
  @Post('import')
  async import(@CurrentUser() user: AuthUser, @Body() body: ImportBody) {
    const pending = await this.unseenAchievements(user.id);
    const report = await this.dataIo.import(user.id, body);
    await this.markImportedAchievementsSeen(user.id, pending);
    const point = await this.snapshots.runForUser(user.id);
    if (!point.recorded) report.skipped.push({ what: 'snapshots', count: 0, reason: point.reason });
    return report;
  }

  /**
   * A restore satisfies a dozen criteria at once, and a stack of celebrations for rows the
   * reader brought with them covers the page for nothing they just did. Only what was
   * already waiting before the file went in stays unseen.
   */
  private async markImportedAchievementsSeen(userId: string, before: string[]) {
    const after = await this.unseenAchievements(userId);
    const imported = after.filter((key) => !before.includes(key));
    if (imported.length) await this.achievements.markSeen(userId, imported);
  }

  /** Gamification never breaks a restore: a failed read just means nothing is marked. */
  private async unseenAchievements(userId: string): Promise<string[]> {
    try {
      return (await this.achievements.build(userId)).unseen;
    } catch {
      return [];
    }
  }

  /**
   * Erase the reader's financial data and keep the account, so a botched import does not
   * cost somebody their email, second factor and API keys. A DELETE with a body, like
   * `DELETE /auth/me`, since a password does not belong in a URL.
   */
  @ThrottleCredentials()
  @Delete('financial')
  wipeFinancial(
    @CurrentUser() user: AuthUser,
    @Body() dto: WipeFinancialDataDto,
  ): Promise<WipeReport> {
    return this.wipe.wipeFinancialData(user.id, dto.password, {
      code: dto.code,
      recoveryCode: dto.recoveryCode,
    });
  }
}

/**
 * The scope the GET was asked for, refused in the same sentence off the same list the
 * POST's `@IsIn` uses, so the two doors cannot disagree.
 */
function scopeAsked(scope: string | undefined): ExportScope {
  if (!scope) return 'full';
  if ((EXPORT_SCOPES as readonly string[]).includes(scope)) return scope as ExportScope;
  throw new BadRequestException(msgWith('backup.scopeUnknown', EXPORT_SCOPES.join(', ')));
}
