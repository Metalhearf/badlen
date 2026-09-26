import { BadRequestException, Body, Controller, Delete, Get, Post, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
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
  ) {}

  /**
   * The default is `full`, and the restricted scope has to be asked for by name: a scope
   * nobody typed is a scope nobody chose, and defaulting the other way round sends a
   * reader away without the history they call their backup.
   *
   * A scope somebody did type and this route cannot honour is refused rather than widened
   * to `full`. This is the one door the reader's whole financial history leaves the
   * application by, and a misspelt `personal` is indistinguishable, in the file that comes
   * back, from a deliberate `full`, since the file states its own scope and nothing else
   * does. What the caller lets out of the application is not this route's to widen.
   *
   * Absent stays the documented default and an empty `?scope=` reads as absent: only a
   * value that was typed and cannot be honoured is refused.
   */
  @Get('export')
  async export(@CurrentUser() user: AuthUser, @Query('scope') scope?: string) {
    const s = scopeAsked(scope);
    const data = await this.dataIo.export(user.id, s);
    // Taking a backup is an achievement of its own, and only the API sees it happen.
    await this.achievements.record(user.id, 'data_exported');
    return data;
  }

  /**
   * The same export, asked for with a body, which is the only reason this route exists
   * beside the GET above: a passphrase in a query string is a passphrase in the access
   * log, in the browser history and in every proxy on the way. Without a passphrase it
   * answers what the GET answers and defaults the same way round.
   *
   * `scope` goes through ExportRequestDto, whose `@IsIn(EXPORT_SCOPES)` answers 400 and
   * names the property. The GET refuses in the same words off the same list, so `dto.scope`
   * is read for what it is: a scope this pipe has already accepted, or none.
   */
  @Post('export')
  async exportWithPassphrase(@CurrentUser() user: AuthUser, @Body() dto: ExportRequestDto) {
    const s: ExportScope = dto.scope ?? 'full';
    const data = await this.dataIo.exportFile(user.id, s, dto.passphrase);
    await this.achievements.record(user.id, 'data_exported');
    return data;
  }

  /**
   * Restore a file. The body is whatever was on the reader's disk, which is why it is
   * typed as a file to read rather than as an export this process wrote: the version is
   * checked first, and an unknown one is a 400 rather than a partial restore.
   *
   * Both shapes are accepted, a plain export and a sealed envelope, and the answer says
   * which arrived. A sealed one needs `passphrase` beside it in the request; that key
   * belongs to the request and never to the file.
   *
   * The answer is the report and not an acknowledgement: it names every table it wrote and
   * everything it declined to write, with the reason.
   *
   * It writes everything a point of the curve is made of, so it takes one: a `personal`
   * file carries no history and its reader would otherwise read a correct net worth over
   * an empty chart until the nightly job ran. A `full` file's points are restored and
   * never rewritten, or this machine's reading would replace the backup's own history.
   *
   * That point is taken after the restore has already succeeded, and it is the restore
   * this route answers for. A reader told their backup failed when every row of it is in
   * their database restores it again, and the second landing is the one that can go
   * wrong. So the point is a line of the report and never the status code.
   */
  @Post('import')
  async import(@CurrentUser() user: AuthUser, @Body() body: ImportBody) {
    const report = await this.dataIo.import(user.id, body);
    const point = await this.snapshots.runForUser(user.id);
    if (!point.recorded) report.skipped.push({ what: 'snapshots', count: 0, reason: point.reason });
    return report;
  }

  /**
   * Erase the reader's financial data and leave the reader: the middle option between
   * resetting the course progress and deleting the account, so a botched import does not
   * cost somebody their email, their second factor and their API keys.
   *
   * A DELETE with a body, like `DELETE /auth/me`: the password proves the person in front
   * of the browser, and a password does not belong in a URL. The answer is the count of
   * what went, table by table.
   */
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
 * The scope the GET was asked for: `full` when none was named, the named one when it is
 * one of the two, and a refusal otherwise.
 *
 * The sentence and the accepted set are the ones the POST's `@IsIn` renders and is built
 * from, so a scope added or renamed cannot be accepted by one door and refused by the
 * other, or described differently by the two refusals.
 */
function scopeAsked(scope: string | undefined): ExportScope {
  if (!scope) return 'full';
  if ((EXPORT_SCOPES as readonly string[]).includes(scope)) return scope as ExportScope;
  throw new BadRequestException(msgWith('backup.scopeUnknown', EXPORT_SCOPES.join(', ')));
}
