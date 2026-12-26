import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import PDFDocument from 'pdfkit';
import { decompress } from 'wawoff2';
import type { Letter } from './hand-over.service';

// The app's own face, embedded: the standard PDF fonts encode no more than Latin-1.
// fontsource ships WOFF2 only, and fontkit misdraws its accented composites (é, ö),
// so the face is unpacked to TrueType before pdfkit reads it.
const face = async (path: string) => Buffer.from(await decompress(readFileSync(path)));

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
    regular: await face(
      require.resolve('@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2'),
    ),
    bold: await face(
      require.resolve('@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2'),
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
