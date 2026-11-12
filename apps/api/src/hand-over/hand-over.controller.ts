import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Post,
  Put,
  StreamableFile,
} from '@nestjs/common';
import { CurrentUser, Public, type AuthUser } from '../auth/decorators';
import { Throttle } from '@nestjs/throttler';
import { CREDENTIAL_LIMIT, CREDENTIAL_TTL_MS, ThrottleCredentials } from '../common/throttling';
import { msg } from '../common/errors';
import { HandOverService } from './hand-over.service';
import { RelayService } from './relay.service';
import {
  DossierDto,
  HandOverDto,
  OpeningCodeDto,
  RelayDto,
  RelayLinkDto,
  StopRelayDto,
} from './dto';

@Controller('hand-over')
export class HandOverController {
  constructor(
    private readonly handOver: HandOverService,
    private readonly relay: RelayService,
  ) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.handOver.get(user.id);
  }

  @Put()
  async save(@CurrentUser() user: AuthUser, @Body() dto: HandOverDto) {
    const saved = await this.handOver.save(user.id, dto);
    await this.relay.letterChanged(user.id);
    return saved;
  }

  /** Inline, so the browser opens it where it can be printed or saved. Laid out on the
   * one event loop, so held to the secret-check rate rather than the global one. */
  @Throttle({ default: { limit: CREDENTIAL_LIMIT, ttl: CREDENTIAL_TTL_MS } })
  @Get('letter')
  async letter(@CurrentUser() user: AuthUser) {
    return new StreamableFile(await this.handOver.letter(user.id), {
      type: 'application/pdf',
      disposition: `inline; filename="${msg('letter.filename')}"`,
    });
  }

  @Get('relay')
  relayStatus(@CurrentUser() user: AuthUser) {
    return this.relay.status(user.id);
  }

  // This route and the next answer the opening code, which nothing on the way may keep.
  @ThrottleCredentials()
  @Put('relay')
  @Header('Cache-Control', 'no-store')
  setUpRelay(@CurrentUser() user: AuthUser, @Body() dto: RelayDto) {
    const { password, code, recoveryCode, ...relay } = dto;
    return this.relay.setUp(user.id, { ...relay, password }, { code, recoveryCode });
  }

  @ThrottleCredentials()
  @Post('relay/code')
  @Header('Cache-Control', 'no-store')
  openingCode(@CurrentUser() user: AuthUser, @Body() dto: OpeningCodeDto) {
    const { password, renew, code, recoveryCode } = dto;
    return this.relay.openingCode(user.id, { password, renew }, { code, recoveryCode });
  }

  @ThrottleCredentials()
  @Post('relay/trial')
  @HttpCode(204)
  trial(@CurrentUser() user: AuthUser, @Body() dto: StopRelayDto) {
    return this.relay.trial(user.id, dto.password, {
      code: dto.code,
      recoveryCode: dto.recoveryCode,
    });
  }

  @ThrottleCredentials()
  @Delete('relay')
  @HttpCode(204)
  stopRelay(@CurrentUser() user: AuthUser, @Body() dto: StopRelayDto) {
    return this.relay.stop(user.id, dto.password, {
      code: dto.code,
      recoveryCode: dto.recoveryCode,
    });
  }

  /** "I am here", from the banner: a press, never a page that merely loaded. */
  @Post('alive')
  @HttpCode(204)
  alive(@CurrentUser() user: AuthUser) {
    return this.relay.alive(user.id);
  }

  // The four below answer the links the relay mails: the reader's own reminder, and the
  // relative's, who has no account. Nothing in them can bring the letter forward.
  @Public()
  @ThrottleCredentials()
  @Post('alive/link')
  @HttpCode(204)
  aliveByLink(@Body() dto: RelayLinkDto) {
    return this.relay.aliveByLink(dto.token);
  }

  @Public()
  @ThrottleCredentials()
  @Post('relay/confirm')
  @HttpCode(204)
  confirmRelative(@Body() dto: RelayLinkDto) {
    return this.relay.confirm(dto.token);
  }

  @Public()
  @ThrottleCredentials()
  @Post('relay/decline')
  @HttpCode(204)
  declineRelative(@Body() dto: RelayLinkDto) {
    return this.relay.decline(dto.token);
  }

  @Public()
  @ThrottleCredentials()
  @Post('dossier')
  dossier(@Body() dto: RelayLinkDto) {
    return this.relay.dossier(dto.token);
  }

  @Public()
  @ThrottleCredentials()
  @Post('dossier/letter')
  async dossierLetter(@Body() dto: DossierDto) {
    return new StreamableFile(await this.relay.dossierLetter(dto.token, dto.code), {
      type: 'application/pdf',
      disposition: `attachment; filename="${msg('letter.filename')}"`,
    });
  }
}
