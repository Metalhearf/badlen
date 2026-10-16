import type { Locale } from '@badlen/shared';

/**
 * The shell every message this product sends is drawn in, and the only place that knows
 * what one looks like: a caller hands over a heading, its paragraphs and at most one
 * action, never a tag.
 *
 * It is written the way mail is written and not the way the app is. The app's dark
 * palette is copied out as literal hex into inline attributes, because a message carries
 * no stylesheet, no custom property and, under Outlook's Word engine, no flexbox and no
 * grid. The values are the `[data-theme='dark']` block of apps/web/src/index.css, which
 * is Tokyo Night; nothing here can follow that block when it moves.
 *
 * A dark ground is the fragile half, and it is handled in three layers. `color-scheme`
 * tells the clients that read it that the message is already dark, which is what stops
 * Apple Mail, iOS and Outlook on the web from inverting it. Every cell then states its
 * own ground as an attribute and again as a declaration, so a client that rewrites
 * colours finds ground and ink together and a full inversion turns the message into a
 * readable light one rather than into light ink on a light page. The last layer is for
 * Outlook on Android, the one client that rewrites one side only: it marks what it
 * touched with `data-ogsc` and `data-ogsb`, so every colour here also travels as a class
 * the block below puts back.
 */

const PAPER = '#1a1b26';
const SURFACE = '#1f2335';
const DEEP = '#24283b';
const INK = '#c0caf5';
const INK_SOFT = '#a9b1d6';
const LINE = '#292e42';
const BRAND = '#7aa2f7';

const GROUNDS: Record<string, string> = {
  [PAPER]: 'g-paper',
  [SURFACE]: 'g-surface',
  [DEEP]: 'g-deep',
  [LINE]: 'g-line',
  [BRAND]: 'g-brand',
};
const INKS: Record<string, string> = {
  [INK]: 'i-ink',
  [INK_SOFT]: 'i-soft',
  [BRAND]: 'i-brand',
  [PAPER]: 'i-paper',
};

const RESTORE = [
  ...Object.entries(GROUNDS).map(
    ([color, name]) =>
      `[data-ogsc] .${name},[data-ogsb] .${name}{background-color:${color}!important}`,
  ),
  ...Object.entries(INKS).map(
    ([color, name]) => `[data-ogsc] .${name},[data-ogsb] .${name}{color:${color}!important}`,
  ),
].join('');

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export interface MailBody {
  heading: string;
  paragraphs: string[];
  /** The one thing the reader is asked to do, as a button and again as a link they can copy. */
  action?: { label: string; url: string; caption: string };
  footer?: string;
}

const esc = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const td = (bg: string, style: string, content: string, attrs = '') =>
  `<td class="${GROUNDS[bg]}" bgcolor="${bg}"${attrs} style="background-color:${bg};${style}">${content}</td>`;

const text = (color: string, style: string, content: string) =>
  `<div class="${INKS[color]} ${GROUNDS[SURFACE]}" style="color:${color};${style}">${content}</div>`;

const row = (padding: string, content: string, radius = '') =>
  `<tr>${td(SURFACE, `font-family:${FONT};padding:${padding};${radius}`, content)}</tr>`;

const paragraph = (value: string) =>
  row('16px 28px 0', text(INK_SOFT, 'font-size:15px;line-height:24px;', esc(value)));

function action({ label, url, caption }: NonNullable<MailBody['action']>): string {
  const href = esc(url);
  const button = td(
    BRAND,
    'border-radius:10px;',
    `<a class="i-paper g-brand" href="${href}" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:15px;font-weight:700;color:${PAPER};background-color:${BRAND};text-decoration:none;border-radius:10px;">${esc(label)}</a>`,
  );
  const plain = td(
    DEEP,
    'border-radius:8px;padding:12px 14px;font-family:Consolas,Menlo,monospace;font-size:13px;line-height:20px;word-break:break-all;',
    `<a class="i-brand g-deep" href="${href}" style="color:${BRAND};text-decoration:underline;">${href}</a>`,
  );
  return (
    row(
      '26px 28px 0',
      `<table role="presentation" class="${GROUNDS[SURFACE]}" cellpadding="0" cellspacing="0" border="0"><tr>${button}</tr></table>`,
    ) +
    row('24px 28px 0', text(INK_SOFT, 'font-size:13px;line-height:20px;', esc(caption))) +
    row(
      '10px 28px 0',
      `<table role="presentation" class="${GROUNDS[SURFACE]}" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${plain}</tr></table>`,
    )
  );
}

const footer = (value: string) =>
  row(
    '26px 28px 0',
    `<table role="presentation" class="${GROUNDS[SURFACE]}" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>` +
      td(LINE, 'height:1px;line-height:1px;font-size:0;', '&nbsp;') +
      `</tr></table>`,
  ) + row('18px 28px 0', text(INK_SOFT, 'font-size:13px;line-height:20px;', esc(value)));

export function emailHtml(locale: Locale, subject: string, body: MailBody): string {
  const card = [
    row(
      '28px 28px 0',
      text(
        BRAND,
        'font-size:13px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;',
        'Badlen',
      ),
      'border-radius:14px 14px 0 0;',
    ),
    row(
      '14px 28px 0',
      text(INK, 'font-size:21px;line-height:28px;font-weight:700;', esc(body.heading)),
    ),
    ...body.paragraphs.map(paragraph),
    body.action ? action(body.action) : '',
    body.footer ? footer(body.footer) : '',
    row('28px 28px 0', '&nbsp;', 'border-radius:0 0 14px 14px;line-height:0;font-size:0;'),
  ].join('');

  return `<!doctype html>
<html lang="${locale}" style="background-color:${PAPER};">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${esc(subject)}</title>
<style>:root{color-scheme:dark;supported-color-schemes:dark}${RESTORE}</style>
</head>
<body class="g-paper i-ink" bgcolor="${PAPER}" style="margin:0;padding:0;background-color:${PAPER};color:${INK};font-family:${FONT};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAPER}" style="background-color:${PAPER};">
<tr>${td(
    PAPER,
    'padding:32px 16px;',
    `
<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" align="center" bgcolor="${SURFACE}" style="width:100%;max-width:560px;background-color:${SURFACE};border-radius:14px;">
${card}
</table>
<!--[if mso]></td></tr></table><![endif]-->
`,
    ' align="center"',
  )}</tr>
</table>
</body>
</html>`;
}
