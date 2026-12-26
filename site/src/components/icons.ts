/*
  Every glyph the showcase inlines, marked once on the way in.

  The icon files are verbatim copies of their Lucide modules, which `icons/LICENSE.txt`
  depends on to stay true, so the marking an inlined drawing needs is added here rather
  than written into the files. Going through this module is also what makes it hard to
  forget: an icon added tomorrow is added to this list and is marked by being on it.

  The marking is the decorative one, because every one of these sits beside a word or in a
  control that carries its own label. A glyph that is ever the only content of a control
  does not belong here -- it needs a name, not hiding.
*/
import bitcoinRaw from '../assets/icons/bitcoin.svg?raw';
import bookOpenRaw from '../assets/icons/book-open.svg?raw';
import buildingComplexRaw from '../assets/icons/building-complex.svg?raw';
import calculatorRaw from '../assets/icons/calculator.svg?raw';
import chartAreaRaw from '../assets/icons/chart-area.svg?raw';
import chartCandlestickRaw from '../assets/icons/chart-candlestick.svg?raw';
import chartColumnRaw from '../assets/icons/chart-column.svg?raw';
import chartLineRaw from '../assets/icons/chart-line.svg?raw';
import chevronDownRaw from '../assets/icons/chevron-down.svg?raw';
import closeRaw from '../assets/icons/x.svg?raw';
import ellipsisRaw from '../assets/icons/ellipsis.svg?raw';
import eyeRaw from '../assets/icons/eye.svg?raw';
import eyeOffRaw from '../assets/icons/eye-off.svg?raw';
import funnelRaw from '../assets/icons/funnel.svg?raw';
import creditCardRaw from '../assets/icons/credit-card.svg?raw';
import dicesRaw from '../assets/icons/dices.svg?raw';
import githubRaw from '../assets/icons/github.svg?raw';
import handCoinsRaw from '../assets/icons/hand-coins.svg?raw';
import houseRaw from '../assets/icons/house.svg?raw';
import leafRaw from '../assets/icons/leaf.svg?raw';
import infoRaw from '../assets/icons/info.svg?raw';
import landmarkRaw from '../assets/icons/landmark.svg?raw';
import monitorPlayRaw from '../assets/icons/monitor-play.svg?raw';
import notebookRaw from '../assets/icons/notebook.svg?raw';
import paletteRaw from '../assets/icons/palette.svg?raw';
import percentRaw from '../assets/icons/percent.svg?raw';
import receiptEuroRaw from '../assets/icons/receipt-euro.svg?raw';
import scaleRaw from '../assets/icons/scale.svg?raw';
import starRaw from '../assets/icons/star.svg?raw';
import terminalRaw from '../assets/icons/terminal.svg?raw';
import timerRaw from '../assets/icons/timer.svg?raw';
import trendingDownRaw from '../assets/icons/trending-down.svg?raw';
import trophyRaw from '../assets/icons/trophy.svg?raw';

/** Out of the accessibility tree and out of the tab order, which a drawing has no use for. */
const decorative = (svg: string) =>
  svg.replace('<svg', '<svg aria-hidden="true" focusable="false"');

export const bitcoin = decorative(bitcoinRaw);
export const bookOpen = decorative(bookOpenRaw);
export const buildingComplex = decorative(buildingComplexRaw);
export const calculator = decorative(calculatorRaw);
export const chartArea = decorative(chartAreaRaw);
export const chartCandlestick = decorative(chartCandlestickRaw);
export const chartColumn = decorative(chartColumnRaw);
export const chartLine = decorative(chartLineRaw);
export const chevronDown = decorative(chevronDownRaw);
export const close = decorative(closeRaw);
export const ellipsis = decorative(ellipsisRaw);
export const eye = decorative(eyeRaw);
export const eyeOff = decorative(eyeOffRaw);
export const funnel = decorative(funnelRaw);
export const creditCard = decorative(creditCardRaw);
export const dices = decorative(dicesRaw);
export const github = decorative(githubRaw);
export const handCoins = decorative(handCoinsRaw);
export const house = decorative(houseRaw);
export const info = decorative(infoRaw);
export const landmark = decorative(landmarkRaw);
export const leaf = decorative(leafRaw);
export const notebook = decorative(notebookRaw);
export const palette = decorative(paletteRaw);
export const percent = decorative(percentRaw);
export const receiptEuro = decorative(receiptEuroRaw);
export const scale = decorative(scaleRaw);
export const monitorPlay = decorative(monitorPlayRaw);
export const star = decorative(starRaw);
export const terminal = decorative(terminalRaw);
export const timer = decorative(timerRaw);
export const trendingDown = decorative(trendingDownRaw);
export const trophy = decorative(trophyRaw);
