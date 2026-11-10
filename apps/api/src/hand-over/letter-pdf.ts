import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import PDFDocument from 'pdfkit';
import type { Letter } from './hand-over.service';

// The app's own face, embedded: the standard PDF fonts encode no more than Latin-1.
// Unwrapped once here: left as WOFF, every letter paid a pure-JS inflate of both fonts.
const face = (path: string) => sfnt(readFileSync(path));

/** A WOFF 1.0 file as the plain font it wraps: its tables inflated, under an sfnt directory. */
function sfnt(woff: Buffer): Buffer {
  if (woff.toString('latin1', 0, 4) !== 'wOFF') throw new Error('not a WOFF font');
  const count = woff.readUInt16BE(12);
  const tables = Array.from({ length: count }, (_, i) => {
    const at = 44 + 20 * i;
    const offset = woff.readUInt32BE(at + 4);
    const packed = woff.readUInt32BE(at + 8);
    const raw = woff.subarray(offset, offset + packed);
    return {
      tag: woff.subarray(at, at + 4),
      checksum: woff.readUInt32BE(at + 16),
      data: packed < woff.readUInt32BE(at + 12) ? inflateSync(raw) : raw,
    };
  });
  const log = Math.floor(Math.log2(count));
  const head = Buffer.alloc(12 + 16 * count);
  head.writeUInt32BE(woff.readUInt32BE(4), 0);
  head.writeUInt16BE(count, 4);
  head.writeUInt16BE(16 << log, 6);
  head.writeUInt16BE(log, 8);
  head.writeUInt16BE(16 * count - (16 << log), 10);
  const body: Buffer[] = [];
  let offset = head.length;
  tables.forEach((t, i) => {
    t.tag.copy(head, 12 + 16 * i);
    head.writeUInt32BE(t.checksum, 16 + 16 * i);
    head.writeUInt32BE(offset, 20 + 16 * i);
    head.writeUInt32BE(t.data.length, 24 + 16 * i);
    const padded = Buffer.alloc((t.data.length + 3) & ~3);
    t.data.copy(padded);
    body.push(padded);
    offset += padded.length;
  });
  return Buffer.concat([head, ...body]);
}
// On the first letter, not at load: the demonstration's API runs where there is no file system.
let fonts: { regular: Buffer; bold: Buffer } | undefined;
const MARGIN = 56;
const AMOUNT_WIDTH = 110;
const INK = '#1a1a1a';
const SOFT = '#555555';

// IBM Plex has no U+202F, which French puts before every colon: the wider no-break space holds the line together.
// shortcut: the latin subset only, so a character outside it prints blank; embed a fuller font if readers write other scripts.
// A zero-width break every 40 characters of an unbroken run: pdfkit splits a word too wide
// for the line one character at a time, and 4 000 of them held the event loop five seconds.
const printable = (text: string) => text.replaceAll(' ', ' ').replace(/\S{40}(?=\S)/g, '$&\u200b');

/** Lays the letter out on A4 pages, numbered at the foot, and seals it under `password`. */
export async function renderLetter(letter: Letter, password?: string): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGIN,
    bufferPages: true,
    info: { Title: letter.title },
    // AES-256; the owner password is thrown away, so nobody holds more rights than the reader.
    ...(password && {
      pdfVersion: '1.7ext3',
      userPassword: password,
      ownerPassword: randomBytes(24).toString('hex'),
      permissions: { printing: 'highResolution', copying: true },
    }),
  });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) =>
    doc.on('end', () => resolve(Buffer.concat(chunks))),
  );

  fonts ??= {
    regular: face(
      require.resolve('@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff'),
    ),
    bold: face(
      require.resolve('@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff'),
    ),
  };
  doc.registerFont('regular', fonts.regular);
  doc.registerFont('bold', fonts.bold);
  const width = doc.page.width - 2 * MARGIN;
  const room = (height: number) => {
    if (doc.y + height > doc.page.height - MARGIN) doc.addPage();
  };
  const heading = (text: string) => {
    doc.moveDown(1.2);
    room(48);
    doc.font('bold').fontSize(12).fillColor(INK).text(printable(text));
    doc.moveDown(0.3);
  };
  const paragraph = (text: string) =>
    doc.font('regular').fontSize(10.5).fillColor(INK).text(printable(text), { lineGap: 2 });

  doc.font('bold').fontSize(20).fillColor(INK).text(printable(letter.title));
  doc.moveDown(0.2);
  doc.font('regular').fontSize(9).fillColor(SOFT).text(printable(letter.byline));

  for (const s of letter.before) {
    heading(s.heading);
    paragraph(s.text);
  }

  if (letter.accounts) {
    heading(letter.accounts.heading);
    let laid = 0;
    for (const group of letter.accounts.groups) {
      doc.moveDown(0.6);
      room(40);
      doc.font('bold').fontSize(9).fillColor(SOFT).text(printable(group.heading));
      for (const line of group.lines) {
        // Thousands of institutions are still thousands of lines: let other readers in between.
        if (++laid % 200 === 0) await new Promise(setImmediate);
        const nameWidth = line.amount ? width - AMOUNT_WIDTH - 12 : width;
        const name = printable(line.name);
        const detail = printable(line.detail);
        room(
          doc.font('bold').fontSize(10.5).heightOfString(name, { width: nameWidth }) +
            doc.font('regular').fontSize(9).heightOfString(detail, { width: nameWidth }) +
            6,
        );
        const top = doc.y + 4;
        doc
          .font('bold')
          .fontSize(10.5)
          .fillColor(INK)
          .text(name, MARGIN, top, { width: nameWidth });
        const below = doc.y;
        if (line.amount)
          doc.font('regular').text(printable(line.amount), MARGIN + width - AMOUNT_WIDTH, top, {
            width: AMOUNT_WIDTH,
            align: 'right',
          });
        doc.font('regular').fontSize(9).fillColor(SOFT).text(detail, MARGIN, below, {
          width: nameWidth,
        });
      }
    }
    if (letter.accounts.total) {
      doc.moveDown(0.8);
      paragraph(letter.accounts.total);
    }
  }

  for (const s of letter.after) {
    heading(s.heading);
    paragraph(s.text);
  }

  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    // Writing inside the bottom margin would otherwise open a page of its own.
    doc.page.margins.bottom = 0;
    doc
      .font('regular')
      .fontSize(8)
      .fillColor(SOFT)
      .text(printable(letter.footer(i - start + 1, count)), MARGIN, doc.page.height - 36, {
        width,
        align: 'center',
        lineBreak: false,
      });
  }
  doc.end();
  return done;
}
