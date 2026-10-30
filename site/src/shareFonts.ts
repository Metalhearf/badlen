import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

import sharp from 'sharp';

/**
 * The product's two typefaces, handed to the text renderer that draws the share card.
 *
 * ## Why this file exists at all
 *
 * The card is drawn by `sharp`, which sets type through pango, which finds a face through
 * fontconfig, which knows only the fonts installed on the machine. The machines this
 * builds on have none: the CI runner carries whatever Ubuntu ships and never IBM Plex, and
 * a developer's container can carry nothing at all. A card that falls back is not a card
 * with a flaw, it is a card drawn in a face that is not the product's -- or, where there
 * is no font whatsoever, an image with no characters in it and no error anywhere.
 *
 * So nothing is left to the machine. The faces come from `@fontsource`, the same packages
 * `apps/web/src/main.tsx` loads to set the application's own type, and this writes them
 * into a directory of their own with a `fonts.conf` that names that directory and nothing
 * else. `FONTCONFIG_FILE` then points fontconfig at it, so the renderer sees exactly these
 * three files, wherever it runs.
 *
 * ## Why they are converted
 *
 * `@fontsource` ships WOFF and WOFF2; the FreeType inside `sharp`'s libvips reads neither
 * (measured: a directory holding only the WOFF files renders every glyph as a box). WOFF
 * is a compressed wrapper around the plain sfnt tables and `node:zlib` is all it takes to
 * unwrap one, which is `sfnt` below. WOFF2 would need a Brotli-compressed glyph transform
 * and a dependency; WOFF needs neither.
 *
 * ## Why there is a proof below
 *
 * None of this fails loudly when it goes wrong. A renderer that finds no font draws a box
 * for every character and reports nothing -- a finished card, correct in every colour and
 * every measurement, with not one letter in it -- and a renderer that finds the machine's
 * fonts instead of these draws the product's name in whatever Ubuntu ships. `proveFaces`
 * is what makes both of those stop the build: boxes all share one advance, so a column of
 * `i` and a column of `M` come back the same width, and two faces that are really two
 * files cannot measure a sentence identically.
 *
 * ## Why the family names are read rather than written
 *
 * A static `@fontsource` file names its weight inside its family -- the 600 is "IBM Plex
 * Sans SemiBold", the mono 500 is "JetBrains Mono Medium" -- and pango takes a family it
 * cannot find as a reason to hand back another one it can. Naming them here would be two
 * strings that go stale into a silent fallback, so each family is read out of the file's
 * own `name` table and the drawing asks for a face this directory is known to hold.
 */

/** The three faces the card draws in, as `@fontsource` names their files. */
const SOURCES = {
  display: '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff',
  body: '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff',
  mono: '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff',
};

export type Face = keyof typeof SOURCES;

interface Table {
  tag: string;
  checksum: number;
  length: number;
  data: Buffer;
}

/** The tables of a WOFF, each one inflated unless it was stored whole. */
function tables(woff: Buffer): Table[] {
  if (woff.toString('latin1', 0, 4) !== 'wOFF') throw new Error('not a WOFF file');
  const count = woff.readUInt16BE(12);
  return Array.from({ length: count }, (_unused, index) => {
    const at = 44 + index * 20;
    const offset = woff.readUInt32BE(at + 4);
    const compressed = woff.readUInt32BE(at + 8);
    const length = woff.readUInt32BE(at + 12);
    const stored = woff.subarray(offset, offset + compressed);
    return {
      tag: woff.toString('latin1', at, at + 4),
      checksum: woff.readUInt32BE(at + 16),
      length,
      data: compressed < length ? inflateSync(stored) : stored,
    };
  });
}

/** The same tables, back in the sfnt layout FreeType reads: a directory, then 4-byte runs. */
function sfnt(woff: Buffer, parts: Table[]): Buffer {
  const directory = Buffer.alloc(12 + parts.length * 16);
  const largestPowerOfTwo = 2 ** Math.floor(Math.log2(parts.length));
  directory.writeUInt32BE(woff.readUInt32BE(4), 0);
  directory.writeUInt16BE(parts.length, 4);
  directory.writeUInt16BE(largestPowerOfTwo * 16, 6);
  directory.writeUInt16BE(Math.log2(largestPowerOfTwo), 8);
  directory.writeUInt16BE((parts.length - largestPowerOfTwo) * 16, 10);

  const padded: Buffer[] = [];
  let offset = directory.length;
  parts.forEach((part, index) => {
    const at = 12 + index * 16;
    directory.write(part.tag, at, 'latin1');
    directory.writeUInt32BE(part.checksum, at + 4);
    directory.writeUInt32BE(offset, at + 8);
    directory.writeUInt32BE(part.length, at + 12);
    const run = Buffer.alloc(Math.ceil(part.data.length / 4) * 4);
    part.data.copy(run);
    padded.push(run);
    offset += run.length;
  });
  return Buffer.concat([directory, ...padded]);
}

/** Name 1, the family, in the Windows platform's UTF-16 -- the record every font carries. */
function family(parts: Table[]): string {
  const name = parts.find((part) => part.tag === 'name')?.data;
  if (!name) throw new Error('font carries no name table');
  const count = name.readUInt16BE(2);
  const strings = name.readUInt16BE(4);
  for (let index = 0; index < count; index += 1) {
    const at = 6 + index * 12;
    if (name.readUInt16BE(at) === 3 && name.readUInt16BE(at + 6) === 1) {
      const length = name.readUInt16BE(at + 8);
      const offset = strings + name.readUInt16BE(at + 10);
      return Buffer.from(name.subarray(offset, offset + length))
        .swap16()
        .toString('utf16le');
    }
  }
  throw new Error('font names no family');
}

let faces: Record<Face, string> | undefined;
let proof: Promise<void> | undefined;

/**
 * The family name to ask pango for, per face, after pointing fontconfig at this build's
 * own directory. Done once: fontconfig reads `FONTCONFIG_FILE` when it first initialises,
 * so the variable has to be set before anything in the process sets type.
 */
export function fontFaces(): Record<Face, string> {
  if (faces) return faces;
  const require = createRequire(import.meta.url);
  const directory = mkdtempSync(join(tmpdir(), 'badlen-share-fonts-'));
  const names: Partial<Record<Face, string>> = {};
  for (const [face, source] of Object.entries(SOURCES) as [Face, string][]) {
    const woff = readFileSync(require.resolve(source));
    const parts = tables(woff);
    writeFileSync(join(directory, `${face}.ttf`), sfnt(woff, parts));
    names[face] = family(parts);
  }
  writeFileSync(
    join(directory, 'fonts.conf'),
    '<?xml version="1.0"?>\n' +
      '<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">\n' +
      `<fontconfig><dir>${directory}</dir><cachedir>${directory}</cachedir></fontconfig>\n`,
  );
  process.env.FONTCONFIG_FILE = join(directory, 'fonts.conf');
  faces = names as Record<Face, string>;
  return faces;
}

/** How wide one face sets a string, which is all the proof below needs. */
async function measure(face: string, words: string): Promise<number> {
  const png = await sharp({ text: { text: words, font: `${face} 72`, rgba: true } })
    .png()
    .toBuffer();
  return (await sharp(png).metadata()).width;
}

/**
 * That the renderer is really drawing in these three files. Once per build, before the
 * first word of the card is set; the file's own prose says what it catches and why neither
 * failure announces itself.
 */
export function proveFaces(): Promise<void> {
  proof ??= (async () => {
    const found = fontFaces();
    for (const face of ['display', 'body'] as const) {
      const [narrow, wide] = await Promise.all([
        measure(found[face], 'iiiiiiiiii'),
        measure(found[face], 'MMMMMMMMMM'),
      ]);
      if (narrow === wide) {
        throw new Error(
          `the text renderer draws boxes rather than characters: "${found[face]}" set ten ` +
            `narrow letters and ten wide ones at the same ${narrow} pixels. It did not read ` +
            'the fonts this build wrote; see docs/src/shareFonts.ts.',
        );
      }
    }
    const [mono, body] = await Promise.all([
      measure(found.mono, 'Badlen 243 896'),
      measure(found.body, 'Badlen 243 896'),
    ]);
    if (mono === body) {
      throw new Error(
        `the text renderer answered "${found.mono}" and "${found.body}" with one face: both ` +
          `set the same string at ${mono} pixels. It is falling back to a font of the ` +
          "machine's rather than reading the ones this build wrote.",
      );
    }
  })();
  return proof;
}
