#!/usr/bin/env node
/**
 * The press kit's raster files and archive, drawn from the SVGs in `packages/brand/logo/`,
 * which stay the masters: nothing here redraws the mark. Writes `packages/brand/logo/png/`
 * and `packages/brand/logo/badlen-press-kit.zip`, which the press kit page on badlen.fr
 * links to (`site/public/brand` is that directory).
 *
 *   pnpm press-kit
 */
import { readdir, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

const HERE = dirname(fileURLToPath(import.meta.url));
const BRAND = join(HERE, '../packages/brand/logo');
const PNG_DIR = join(BRAND, 'png');
const ARCHIVE = 'badlen-press-kit';

const require = createRequire(join(HERE, '../site/package.json'));
const sharp = (await import(require.resolve('sharp'))).default;

const SYMBOLS = ['colour', 'mono', 'mono-reversed'];
const SYMBOL_SIZES = [64, 128, 256, 512, 1024];
const LOCKUPS = ['colour-on-light', 'colour-on-dark', 'mono', 'mono-reversed'];

/** A symbol is asked for by `width`, a lockup by `scale` over its own size. */
async function render(svg, png, { width, scale }) {
  const source = await readFile(join(BRAND, `${svg}.svg`));
  const { width: native } = await sharp(source).metadata();
  const target = width ?? native * scale;
  const buffer = await sharp(source, { density: (72 * target) / native })
    .resize({ width: target })
    .png({ compressionLevel: 9 })
    .toBuffer();
  await writeFile(join(PNG_DIR, `${png}.png`), buffer);
}

await rm(PNG_DIR, { recursive: true, force: true });
await mkdir(PNG_DIR);
for (const variant of SYMBOLS)
  for (const width of SYMBOL_SIZES)
    await render(`badlen-symbol-${variant}`, `badlen-symbol-${variant}-${width}`, { width });
for (const variant of LOCKUPS)
  for (const layout of ['horizontal', 'stacked'])
    for (const scale of [1, 2])
      await render(
        `badlen-lockup-${variant}-${layout}`,
        `badlen-lockup-${variant}-${layout}-${scale}x`,
        { scale },
      );

/** A plain deflate zip with a fixed date, so a run that changes nothing changes no byte. */
function zip(entries) {
  const DOS_TIME = 0;
  const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
  const local = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const path = Buffer.from(name);
    const packed = deflateRawSync(data, { level: 9 });
    const fields = (header) => {
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(0x0800, 6); // UTF-8 names
      header.writeUInt16LE(8, 8); // deflate
      header.writeUInt16LE(DOS_TIME, 10);
      header.writeUInt16LE(DOS_DATE, 12);
      header.writeUInt32LE(crc32(data), 14);
      header.writeUInt32LE(packed.length, 18);
      header.writeUInt32LE(data.length, 22);
      header.writeUInt16LE(path.length, 26);
    };
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    fields(head);
    local.push(head, path, packed);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    fields(entry.subarray(2));
    entry.writeUInt32LE(offset, 42);
    central.push(entry, path);
    offset += head.length + path.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

const entries = [];
for (const [folder, dir, ext] of [
  ['svg', BRAND, '.svg'],
  ['png', PNG_DIR, '.png'],
]) {
  for (const name of (await readdir(dir)).filter((file) => file.endsWith(ext)).sort())
    entries.push({ name: `${ARCHIVE}/${folder}/${name}`, data: await readFile(join(dir, name)) });
}
const archive = zip(entries);
await writeFile(join(BRAND, `${ARCHIVE}.zip`), archive);

console.log(`${entries.length} files in ${ARCHIVE}.zip, ${(archive.length / 1024).toFixed(0)} kB`);
