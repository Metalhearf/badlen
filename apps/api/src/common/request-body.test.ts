// @vitest-environment node
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Body, Controller, Get, Module, Post, Res } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Response } from 'express';
import { IsString } from 'class-validator';
import { mountBodyParsers } from './request-body';
import { ObjectBodyValidationPipe } from './request-pipeline';
import { CrossSiteWritesGuard, fromAnotherSite } from './cross-site-writes.guard';

const WEB_ORIGIN = 'https://wealth.example';

@Controller()
class ProbeController {
  // Stands in for the sign-in: answers with the body it read and sets a cookie.
  @Post('auth/login')
  login(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    res.cookie('access_token', 'issued');
    return { body: body ?? null };
  }

  @Post('data/import')
  restore() {
    return { ok: true };
  }

  @Get('auth/me')
  me() {
    return { ok: true };
  }
}

@Module({
  controllers: [ProbeController],
  providers: [
    { provide: ConfigService, useValue: { get: () => WEB_ORIGIN } },
    { provide: APP_GUARD, useClass: CrossSiteWritesGuard },
  ],
})
class ProbeModule {}

let app: NestExpressApplication;
let base: string;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [ProbeModule] }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    logger: false,
  });
  mountBodyParsers(app);
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
});

afterAll(async () => {
  await app.close();
});

const post = (path: string, body: string, headers: Record<string, string> = {}) =>
  fetch(`${base}/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  });

describe('the request body', () => {
  it('is read from JSON only, so a form posted from another page carries nothing', async () => {
    const res = await post('/auth/login', 'identifier=attacker&password=secret', {
      'content-type': 'application/x-www-form-urlencoded',
    });
    expect(await res.json()).toMatchObject({ body: null });
  });

  it('is held to 100 KB on an ordinary route, the anonymous ones included', async () => {
    const res = await post('/auth/login', JSON.stringify([...Array(40_000)].map(() => ({}))));
    expect(res.status).toBe(413);
  });

  it('may be large on a restore', async () => {
    const res = await post('/data/import', JSON.stringify({ blob: 'x'.repeat(200_000) }));
    expect(res.status).toBe(201);
  });
});

class NameDto {
  @IsString()
  name!: string;
}

describe('an array sent where a DTO expects an object', () => {
  const pipe = new ObjectBodyValidationPipe({ whitelist: true, forbidNonWhitelisted: true });

  it('is refused whole, with one sentence instead of one per element', async () => {
    const refusal = await pipe
      .transform([{}, {}, {}], { type: 'body', metatype: NameDto })
      .catch((e: { getResponse(): unknown }) => e.getResponse());
    expect(refusal).toMatchObject({ statusCode: 400, message: expect.any(String) });
  });

  it('still passes where the body is not a DTO, as the restore is', async () => {
    const rows = [{ name: 'a' }];
    expect(await pipe.transform(rows, { type: 'body', metatype: Object })).toBe(rows);
    expect(await pipe.transform({ name: 'a' }, { type: 'body', metatype: NameDto })).toEqual({
      name: 'a',
    });
  });
});

describe('a write sent from another site', () => {
  it('is refused, and sets no cookie', async () => {
    const forged: Record<string, string>[] = [
      { origin: 'https://evil.example' },
      { 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'same-site', origin: 'https://evil.wealth.example' },
    ];
    for (const headers of forged) {
      const res = await post('/auth/login', '{}', headers);
      expect(res.status).toBe(403);
      expect(res.headers.get('set-cookie')).toBeNull();
    }
  });

  it('passes from the app itself, from a script, and on a read', async () => {
    expect((await post('/auth/login', '{}', { origin: WEB_ORIGIN })).status).toBe(201);
    expect((await post('/auth/login', '{}', { 'sec-fetch-site': 'same-origin' })).status).toBe(201);
    expect((await post('/auth/login', '{}')).status).toBe(201);
    const read = await fetch(`${base}/api/auth/me`, {
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(read.status).toBe(200);
  });

  it('is judged by the host when an older browser sends only Origin', () => {
    const host = 'wealth.lan:8080';
    expect(fromAnotherSite({ host, origin: 'http://wealth.lan:8080' }, WEB_ORIGIN)).toBe(false);
    expect(fromAnotherSite({ host, origin: 'http://elsewhere.example' }, WEB_ORIGIN)).toBe(true);
    expect(fromAnotherSite({ host, origin: 'null' }, WEB_ORIGIN)).toBe(true);
  });
});
