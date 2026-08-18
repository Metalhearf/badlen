import { Body, Controller, Delete, Get, Post, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { AchievementsService } from '../achievements/achievements.service';
import { DataIoService, type ImportBody, type ExportScope } from './data-io.service';
import { WipeService, type WipeReport } from './wipe.service';
import { ExportRequestDto, WipeFinancialDataDto } from './dto';

@Controller('data')
export class DataIoController {
  constructor(
    private readonly dataIo: DataIoService,
    private readonly wipe: WipeService,
    private readonly achievements: AchievementsService,
  ) {}

  /**
   * The default is `full`, and the restricted scope has to be asked for by name.
   *
   * Defaulting the other way round, so that anything the caller does not spell as `full`
   * silently produces a `personal` file, sends a reader taking what they call their
   * backup away without their daily snapshots, their price history and their
   * achievement dates. A backup has to be a backup, and a scope nobody typed is a
   * scope nobody chose. A misspelt one lands on `full` for the same reason: of the two
   * ways to be wrong, carrying too much is the one that loses nothing.
   */
  @Get('export')
  async export(@CurrentUser() user: AuthUser, @Query('scope') scope?: string) {
    const s: ExportScope = scope === 'personal' ? 'personal' : 'full';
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
   * The one place the two routes part is the misspelt scope, and deliberately. The GET
   * lands it on `full`, because a query string has no schema and refusing it would cost
   * the reader their backup over a typo it cannot describe. Here `scope` goes through
   * ExportRequestDto, whose `@IsIn(['personal', 'full'])` answers 400 and names the
   * property: with a body there is somebody on the other end who can be told, and told
   * beats guessed. Nothing is lost either way, which is the point both halves share.
   */
  @Post('export')
  async exportWithPassphrase(@CurrentUser() user: AuthUser, @Body() dto: ExportRequestDto) {
    const s: ExportScope = dto.scope === 'personal' ? 'personal' : 'full';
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
   */
  @Post('import')
  import(@CurrentUser() user: AuthUser, @Body() body: ImportBody) {
    return this.dataIo.import(user.id, body);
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
