// @vitest-environment node
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Body, Controller, Get, Module, Post, Res } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Response } from 'express';
import { ArrayMaxSize, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { mountBodyParsers } from './request-body';
import { saysLimit } from './dto-message';
import { msg, msgWith } from './errors';
import { ObjectBodyValidationPipe } from './request-pipeline';
import { CrossSiteWritesGuard, fromAnotherSite } from './cross-site-writes.guard';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { DB } from '../prisma/db';
import { emptyDatabase } from './test-db';

const WEB_ORIGIN = 'https://wealth.example';

@Controller()
class ProbeController {
  // Stands in for the sign-in: answers with the body it read and sets a cookie.
  @Post('auth/login')
  login(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    res.cookie('access_token', 'issued');
    return { body: body ?? null };
  }

  @Post(['data/import', 'v1/import', 'course/progress'])
  restore() {
    return { ok: true };
  }

  @Get('auth/me')
  me() {
    return { ok: true };
  }
}

const API_KEY = 'sk_probe';

@Module({
  imports: [JwtModule.register({ secret: 'probe-secret' })],
  controllers: [ProbeController],
  providers: [
    { provide: ConfigService, useValue: { get: () => WEB_ORIGIN } },
    {
      provide: ApiKeysService,
      useValue: { verify: async (key: string) => (key === API_KEY ? { userId: 'u1' } : null) },
    },
    { provide: DB, useValue: null },
    { provide: APP_GUARD, useClass: CrossSiteWritesGuard },
  ],
})
class ProbeModule {}

let app: NestExpressApplication;
let base: string;
let session: string;

beforeAll(async () => {
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: 'u1', email: 'u1@example.test', username: 'u1', passwordHash: 'x' }]);
  const expiresAt = new Date(Date.now() + 60_000);
  await seed('RefreshToken', [
    { id: 's1', userId: 'u1', tokenHash: 'h-s1', expiresAt },
    { id: 'ended', userId: 'u1', tokenHash: 'h-ended', expiresAt, revokedAt: new Date() },
  ]);
  const moduleRef = await Test.createTestingModule({ imports: [ProbeModule] })
    .overrideProvider(DB)
    .useValue(db)
    .compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    logger: false,
  });
  mountBodyParsers(app);
  app.setGlobalPrefix('api');
  session = await app.get(JwtService).signAsync({ sub: 'u1', sid: 's1' });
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

  it('may be large on a restore, for a caller signed in', async () => {
    const large = JSON.stringify({ blob: 'x'.repeat(200_000) });
    expect((await post('/data/import', large, { cookie: `access_token=${session}` })).status).toBe(
      201,
    );
    expect((await post('/data/import', large, { authorization: `Bearer ${session}` })).status).toBe(
      201,
    );
    expect((await post('/v1/import', large, { authorization: `Bearer ${API_KEY}` })).status).toBe(
      201,
    );
  });

  it('is never read on a restore for anyone else, who meets the 401 a session renews on', async () => {
    const large = JSON.stringify({ blob: 'x'.repeat(200_000) });
    const forged = await new JwtService({ secret: 'another-secret' }).signAsync({ sub: 'u1' });
    const expired = await app.get(JwtService).signAsync({ sub: 'u1' }, { expiresIn: -1 });
    const signedOut = await app.get(JwtService).signAsync({ sub: 'u1', sid: 'ended' });
    const deleted = await app.get(JwtService).signAsync({ sub: 'u1', sid: 'purged' });
    const sessionless = await app.get(JwtService).signAsync({ sub: 'u1' });
    const strangers: Record<string, string>[] = [
      {},
      { cookie: 'access_token=anything' },
      { cookie: `access_token=${forged}` },
      { cookie: `access_token=${expired}` },
      { cookie: `access_token=${signedOut}` },
      { cookie: `access_token=${deleted}` },
      { authorization: `Bearer ${sessionless}` },
      { authorization: `Bearer ${API_KEY}` },
    ];
    for (const headers of strangers) {
      const res = await post('/data/import', large, headers);
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ code: 'session' });
    }
    // A session is not an API key.
    const noKey: Record<string, string>[] = [{}, { authorization: `Bearer ${session}` }];
    for (const headers of noKey) {
      expect((await post('/v1/import', large, headers)).status).toBe(401);
    }
  });

  it('is held to what the route needs, even signed in', async () => {
    const res = await post('/course/progress', JSON.stringify({ blob: 'x'.repeat(3_000_000) }), {
      cookie: `access_token=${session}`,
    });
    expect(res.status).toBe(413);
  });
});

class NameDto {
  @IsString()
  name!: string;
}

class NamesDto {
  @ArrayMaxSize(3, saysLimit('transaction.choicesTooMany'))
  @ValidateNested({ each: true })
  @Type(() => NameDto)
  names!: NameDto[];
}

describe('an array sent where a DTO expects an object', () => {
  const pipe = new ObjectBodyValidationPipe({ whitelist: true, forbidNonWhitelisted: true });

  it('is refused whole, with one sentence instead of one per element', async () => {
    const refusal = await pipe
      .transform([{}, {}, {}], { type: 'body', metatype: NameDto })
      .catch((e: { getResponse(): unknown }) => e.getResponse());
    expect(refusal).toMatchObject({ statusCode: 400, message: expect.any(String) });
  });

  it('is refused whole when a list in it is past its cap, before any element is validated', async () => {
    const refusal = await pipe
      .transform({ names: [...Array(10)].map(() => ({})) }, { type: 'body', metatype: NamesDto })
      .catch((e: { getResponse(): unknown }) => e.getResponse());
    expect(refusal).toMatchObject({
      statusCode: 400,
      message: [msgWith('transaction.choicesTooMany', '3')],
    });
  });

  it('still passes where the body is not a DTO, as the restore is', async () => {
    const rows = [{ name: 'a' }];
    expect(await pipe.transform(rows, { type: 'body', metatype: Object })).toBe(rows);
    expect(await pipe.transform({ name: 'a' }, { type: 'body', metatype: NameDto })).toEqual({
      name: 'a',
    });
  });
});

describe('a body class-transformer would take seconds over', () => {
  const pipe = new ObjectBodyValidationPipe({ whitelist: true, forbidNonWhitelisted: true });
  const refusal = (body: object) =>
    pipe
      .transform(body, { type: 'body', metatype: NameDto })
      .then(() => null)
      .catch((e: { getResponse(): unknown }) => e.getResponse());
  const keys = (n: number) => Object.fromEntries([...Array(n).keys()].map((i) => [i, 0]));
  const nested = (depth: number): object => (depth ? { name: nested(depth - 1) } : {});

  it('is refused before it is built: 80 000 keys in one object held the process 9.6 s', async () => {
    const t0 = performance.now();
    expect(await refusal({ name: keys(80_000) })).toMatchObject({
      statusCode: 400,
      message: msg('request.tooLarge'),
    });
    expect(performance.now() - t0).toBeLessThan(500);
  });

  it('is refused when its objects together hold too many keys, or nest too deep', async () => {
    expect(await refusal({ name: [...Array(20)].map(() => keys(2_000)) })).not.toBeNull();
    expect(await refusal({ name: [...Array(300_000)].map(() => ({ a: 0 })) })).not.toBeNull();
    expect(await refusal(nested(40))).not.toBeNull();
  });

  it('lets through what a real request carries', async () => {
    // Turned down for not being a string, not for its size: the course keeps 2 000 lessons.
    expect(await refusal({ name: keys(2_000) })).not.toMatchObject({
      message: msg('request.tooLarge'),
    });
    expect(await refusal({ name: 'a' })).toBeNull();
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
