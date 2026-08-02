import { BadRequestException, ValidationPipe, type ValidationError } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { PutProgressDto } from './course.controller';
import { CourseService } from './course.service';

const USER = 'user-1';

/**
 * The one row this service reads and writes, held in memory. Nothing here filters, on
 * purpose: the whole question the file asks is what the sanitizer keeps, so the double
 * has to hand back exactly what was written to it.
 */
function makeService() {
  let row: { userId: string; read: unknown; quiz: unknown } | null = null;
  const prisma = {
    courseProgress: {
      findUnique: async () => row,
      upsert: async ({ create, update }: { create: object; update: object }) => {
        row = row ? { ...row, ...update } : { userId: USER, ...(create as typeof row) }!;
        return row;
      },
      deleteMany: async () => {
        const count = row ? 1 : 0;
        row = null;
        return { count };
      },
    },
  };
  return { service: new CourseService(prisma as never) };
}

/**
 * What the sanitizer lets through, asserted against the docblock above it.
 *
 * The claim under test is the one about keys: the docblock used to say unknown ones are
 * dropped, and a chapter slug is never checked at all, because the course text lives in
 * the web bundle and this process holds no list to measure a slug against.
 */
describe('CourseService.put, ce que le nettoyage garde', () => {
  it('garde un slug de chapitre dont le serveur n a jamais entendu parler', async () => {
    const { service } = makeService();
    const out = await service.put(USER, {
      read: { 'pas-un-chapitre': [0, 2] },
      quiz: { 'pas-un-chapitre': { '0': [1] } },
    });
    expect(out.read).toEqual({ 'pas-un-chapitre': [0, 2] });
    expect(out.quiz).toEqual({ 'pas-un-chapitre': { '0': [1] } });
    // And it comes straight back on the next read, so nothing downstream drops it either.
    expect(await service.get(USER)).toEqual(out);
  });

  it('laisse tomber ce qui n a pas la forme, sans rien refuser', async () => {
    const { service } = makeService();
    const out = await service.put(USER, {
      read: { pasUneListe: 'nope', chapitre: [2, 1.5, -1, 1000, 0, 2] },
      quiz: { chapitre: { pasUnIndex: [0], '1': [0, 'a', 3] } },
    });
    // The float, the negative, the out-of-range index and the duplicate all go; the
    // rest is deduplicated and sorted. A non-list value takes its key with it.
    expect(out.read).toEqual({ chapitre: [0, 2] });
    // A quiz section key has to read as a whole number, so that one *is* dropped, and a
    // pick that is not an index becomes null rather than taking the section with it.
    expect(out.quiz).toEqual({ chapitre: { '1': [0, null, 3] } });
  });

  it('coupe aux plafonds au lieu de refuser', async () => {
    const { service } = makeService();
    const read: Record<string, number[]> = {};
    for (let i = 0; i < 45; i++) read[`c${i}`] = i === 0 ? [...Array(250).keys()] : [0];
    const out = await service.put(USER, { read });
    expect(Object.keys(out.read)).toHaveLength(40);
    expect(out.read.c0).toHaveLength(200);
  });
});

/**
 * The tolerance stops at the sanitizer. The pipe is the one main.ts installs, options and
 * all, so what is refused here is what a request is refused.
 */
describe('PUT /course/progress, le corps lui-meme', () => {
  async function throughPipe(payload: object) {
    let refused: string[] = [];
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors: ValidationError[]) => {
        refused = errors.map((e) => e.property).sort();
        return new BadRequestException(refused);
      },
    });
    const body = (await pipe
      .transform(payload, { type: 'body', metatype: PutProgressDto })
      .catch(() => null)) as PutProgressDto | null;
    return { refused, body };
  }

  it('refuse une troisieme carte a cote de read et quiz', async () => {
    expect((await throughPipe({ read: {}, quiz: {}, notes: {} })).refused).toEqual(['notes']);
  });

  it('accepte les deux cartes, et aucune des deux', async () => {
    for (const payload of [{ read: {}, quiz: {} }, {}]) {
      const { refused, body } = await throughPipe(payload);
      expect(refused).toEqual([]);
      expect(body).not.toBeNull();
    }
  });
});
