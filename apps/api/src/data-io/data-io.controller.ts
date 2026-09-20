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
   * The default is `full`, and the restricted scope has to be asked for by name.
   *
   * Defaulting the other way round, so that anything the caller does not spell as `full`
   * silently produces a `personal` file, sends a reader taking what they call their
   * backup away without their daily snapshots, their price history and their
   * achievement dates. A backup has to be a backup, and a scope nobody typed is a
   * scope nobody chose.
   *
   * A scope somebody did type and this route cannot honour is refused, and that is a
   * change: it used to land on `full` too, on the argument that of the two ways to be
   * wrong, carrying too much loses nothing. Nothing is lost, but something is given.
   * This route is the one door the reader's whole financial history leaves the
   * application by, and a request for a part of it that is answered with all of it --
   * over a typo, or over a scope renamed one day -- hands out more than was asked for
   * and says nothing about having done so. `personal` misspelt as `personel` is
   * indistinguishable, in the file that comes back, from a deliberate `full`: the file
   * states its own scope, so it says `full`, and it is the only thing that says so.
   * What the caller decides to let out of the application is not this route's to widen.
   *
   * So the refusal is not there to protect the file, it is there so a caller who asked
   * for something is answered it or told why not. Absent stays the documented default
   * and an empty `?scope=` is read as absent, exactly as `GET /dashboard` reads an empty
   * parameter: only a value that was typed and cannot be honoured is refused.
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
   * log, in the browser history and in every proxy on the way. Without a passphrase this
   * answers exactly what the GET answers, and it defaults the same way round: `full`
   * unless `personal` is asked for by name, an absent scope and a `null` one included.
   *
   * The two routes no longer part on the misspelt scope, and this one is why. `scope`
   * goes through ExportRequestDto, whose `@IsIn(EXPORT_SCOPES)` answers 400 and names the
   * property, and the argument for it -- with somebody on the other end who can be told,
   * told beats guessed -- was never about there being a schema here. There is somebody on
   * the other end of the GET too. So the GET refuses in the same words off the same list,
   * and `dto.scope` is read for what it is: a scope this pipe has already accepted, or
   * none.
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
   * which one arrived. A sealed one needs `passphrase` beside it in the request; that
   * key belongs to the request and never to the file.
   *
   * The answer is the report, not an acknowledgement: it names every table it wrote and
   * everything it declined to write, with the reason.
   *
   * It writes everything a point of the curve is made of, so it takes one: a `personal`
   * file carries no history by construction, and its reader used to read a correct net
   * worth over an empty chart until the nightly job ran. Restored, never rewritten: a
   * `full` file carries the points as they were taken, and recomputing them here would
   * replace the backup's own history with this machine's reading of it.
   */
  @Post('import')
  async import(@CurrentUser() user: AuthUser, @Body() body: ImportBody) {
    const report = await this.dataIo.import(user.id, body);
    await this.snapshots.runForUser(user.id);
    return report;
  }

  /**
   * Erase the reader's financial data and leave the reader.
   *
   * The third thing this tab can do, between resetting the course progress and
   * deleting the account, and it exists because those two were the only options: a
   * botched import or a set of test figures cost a reader their email, their second
   * factor and their API keys, because nothing smaller was on offer.
   *
   * A DELETE with a body, like `DELETE /auth/me`: the password proves the person in
   * front of the browser, and a password does not belong in a URL. The answer is the
   * count of what went, table by table, for the same reason the restore answers with
   * what it wrote.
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
 * The sentence is `backup.scopeUnknown`, which is the one the POST's `@IsIn` renders, and
 * the accepted set is `EXPORT_SCOPES`, which is the one that decorator is built from. Two
 * doors onto one export, one list and one sentence between them: a scope added or renamed
 * tomorrow cannot be accepted by one door and refused by the other, and cannot be
 * described differently by the two refusals.
 */
function scopeAsked(scope: string | undefined): ExportScope {
  if (!scope) return 'full';
  if ((EXPORT_SCOPES as readonly string[]).includes(scope)) return scope as ExportScope;
  throw new BadRequestException(msgWith('backup.scopeUnknown', EXPORT_SCOPES.join(', ')));
}
