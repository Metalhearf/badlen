import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';
import { decompress } from 'wawoff2';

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
 * `@fontsource` ships WOFF2 only. WOFF2 is a Brotli-compressed form with a glyph transform,
 * and `wawoff2` (the Google reference decoder, compiled to WebAssembly) unpacks it to the
 * plain TrueType file the renderer is given.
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
  display: '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2',
  body: '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2',
  mono: '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2',
};

export type Face = keyof typeof SOURCES;

/** A table of a TrueType file, found through its sfnt directory. */
function table(ttf: Buffer, tag: string): Buffer | undefined {
  const count = ttf.readUInt16BE(4);
  for (let index = 0; index < count; index += 1) {
    const at = 12 + index * 16;
    if (ttf.toString('latin1', at, at + 4) === tag) {
      const offset = ttf.readUInt32BE(at + 8);
      return ttf.subarray(offset, offset + ttf.readUInt32BE(at + 12));
    }
  }
  return undefined;
}

/** Name 1, the family, in the Windows platform's UTF-16 -- the record every font carries. */
function family(ttf: Buffer): string {
  const name = table(ttf, 'name');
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
let loaded: Promise<Record<Face, string>> | undefined;
let proof: Promise<void> | undefined;

/**
 * Unpacks the three faces to TrueType in a directory of this build's own and points fontconfig at
 * it. Done once: fontconfig reads `FONTCONFIG_FILE` when it first initialises, so the variable has
 * to be set before anything in the process sets type.
 */
export function loadFaces(): Promise<Record<Face, string>> {
  loaded ??= (async () => {
    const require = createRequire(import.meta.url);
    const directory = mkdtempSync(join(tmpdir(), 'badlen-share-fonts-'));
    const names: Partial<Record<Face, string>> = {};
    for (const [face, source] of Object.entries(SOURCES) as [Face, string][]) {
      const ttf = Buffer.from(await decompress(readFileSync(require.resolve(source))));
      writeFileSync(join(directory, `${face}.ttf`), ttf);
      names[face] = family(ttf);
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
  })();
  return loaded;
}

/** The family name to ask pango for, once `loadFaces` has resolved. */
export function faceName(face: Face): string {
  if (!faces) throw new Error('the share card faces are not loaded: await loadFaces() first');
  return faces[face];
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
    const found = await loadFaces();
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
