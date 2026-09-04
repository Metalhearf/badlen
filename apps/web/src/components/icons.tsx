import type { ComponentType } from 'react';
import {
  LayoutDashboard,
  List,
  PieChart,
  Settings,
  Award,
  Layers,
  ChevronLeft,
  ChevronUp,
  LayoutGrid,
  Sun,
  Moon,
  Trash2,
  Download,
  Plus,
  RefreshCw,
  Archive,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Pencil,
  LogOut,
  PiggyBank,
  Menu,
  X,
  TrendingUp,
  TrendingDown,
  Flag,
  Target,
  Percent,
  LineChart,
  Home,
  Calculator,
  Timer,
  Info,
  AlertTriangle,
  CircleCheck,
  Trophy,
  BarChart3,
  Landmark,
  Eye,
  EyeOff,
  BookOpen,
  Wallet,
  Coins,
  Circle,
  ArrowUpRight,
  GitFork,
  ShieldCheck,
  ShieldOff,
  StickyNote,
  Search,
  Telescope,
  Dices,
  ChartCandlestick,
  ChartArea,
  CreditCard,
  Notebook,
  Bitcoin,
  HandCoins,
  Building2,
  Gem,
  Shapes,
  ListTree,
  Lock,
  type LucideProps,
} from 'lucide-react';

/**
 * App icons are thin wrappers over lucide-react so we keep one consistent line
 * set. Defaults (18px, 1.6 stroke) match the editorial tone; any prop can be
 * overridden per call site (size, width/height, className for rotation…).
 */
function make(Base: React.ComponentType<LucideProps>) {
  return function Icon(props: LucideProps) {
    return <Base size={18} strokeWidth={1.6} absoluteStrokeWidth {...props} />;
  };
}

export const IconDashboard = make(LayoutDashboard);
export const IconList = make(List);
export const IconPie = make(PieChart);
export const IconSettings = make(Settings);
export const IconAward = make(Award);
export const IconLayers = make(Layers);
export const IconChevronLeft = make(ChevronLeft);
export const IconGrid = make(LayoutGrid);
export const IconSun = make(Sun);
export const IconMoon = make(Moon);
export const IconTrash = make(Trash2);
export const IconDownload = make(Download);
export const IconPlus = make(Plus);
export const IconCaretUp = make(ChevronUp);
export const IconRefresh = make(RefreshCw);
export const IconEye = make(Eye);
export const IconEyeOff = make(EyeOff);
export const IconBook = make(BookOpen);
export const IconArchive = make(Archive);
export const IconArrowUp = make(ArrowUp);
export const IconArrowDown = make(ArrowDown);
export const IconArrowLeft = make(ArrowLeft);
export const IconArrowRight = make(ArrowRight);
export const IconEdit = make(Pencil);
export const IconLogout = make(LogOut);
export const IconBudget = make(PiggyBank);
export const IconMenu = make(Menu);
export const IconClose = make(X);
export const IconTrend = make(TrendingUp);
export const IconTrendDown = make(TrendingDown);
export const IconFlag = make(Flag);
export const IconTarget = make(Target);
export const IconPercent = make(Percent);
export const IconLineChart = make(LineChart);
export const IconHome = make(Home);
export const IconCalculator = make(Calculator);
export const IconTimer = make(Timer);
export const IconInfo = make(Info);
export const IconTrophy = make(Trophy);
export const IconBarChart = make(BarChart3);
export const IconLandmark = make(Landmark);
export const IconAlert = make(AlertTriangle);
export const IconCheck = make(CircleCheck);
export const IconWallet = make(Wallet);
export const IconCoins = make(Coins);
export const IconCircle = make(Circle);
export const IconArrowUpRight = make(ArrowUpRight);

/**
 * The second reading of the wealth curve: the same total drawn as the stack of asset
 * categories it is made of. A closed, filled outline against the open zigzag of
 * `IconLineChart` beside it, which is the difference the button actually makes: one
 * is a line, the other is a surface. Both keep the same axis, so the pair reads as
 * two views of one chart rather than two different charts.
 */
export const IconChartArea = make(ChartArea);

/**
 * The Monte Carlo simulator, in the rail beside the other calculators. Dice rather
 * than another chart glyph: the method is named after the casino, and every neighbour
 * in that rail is already a curve, a bar or a percent sign.
 */
export const IconDice = make(Dices);
/**
 * Next to the link to the repository. lucide carries no GitHub mark, and not by
 * omission: it leaves brand logos out on purpose, so a generic icon is the only
 * choice available here. A fork rather than `Code` or `FileCode`: the row is
 * already labelled "Source code", so an icon about code repeats the label, while a
 * fork says the other half, that the link goes to a public repository the reader
 * can take a copy of.
 */
export const IconGitFork = make(GitFork);

/**
 * The two-factor state of an account, in the admin user list.
 *
 * A pair, and they are only useful as a pair: `ShieldOff` is not `ShieldCheck` in
 * another colour, it is a broken shield struck through from corner to corner. The
 * outline itself differs, so the two states stay apart in greyscale, under any of
 * the twelve palettes, and for a reader who cannot separate green from red. Lucide
 * also carries `ShieldX` and `ShieldAlert`, and both were passed over for the
 * opposite reason: they keep the closed shield of `ShieldCheck` untouched and change
 * only the small mark inside it, which is exactly the difference a hue is asked not
 * to carry alone here.
 */
export const IconShieldCheck = make(ShieldCheck);
export const IconShieldOff = make(ShieldOff);

/**
 * The annotation a reader writes on one operation. A sheet with a folded corner, which is
 * the one shape in the set that says "something added by hand" rather than "a field".
 */
export const IconNote = make(StickyNote);

/** The search over the operations. Decoration inside the box, never a target. */
export const IconSearch = make(Search);

/**
 * What a table of icons hands out: a drawing, at whatever size and colour the caller
 * paints it. Narrower than `LucideProps` on purpose -- the tables below are read by
 * `categoryIcons.test.tsx` and by the accounts rail, and neither has any business
 * setting a viewBox -- and wider than the size alone, because an icon drawn beside a
 * word it repeats is decorative and says so with `aria-hidden`.
 */
export type AppIcon = ComponentType<{
  width?: number;
  height?: number;
  className?: string;
  'aria-hidden'?: boolean;
}>;

/**
 * The entry of the accounts rail that crosses every envelope: every line held, wherever
 * it is held, and what each has gained.
 *
 * A spine with three staggered dashes hanging off it, which is that table row for row:
 * every line names the account holding it ("IWDA.AS - PEA", "BTC - Portefeuille
 * crypto"), so items under their containers is the picture, not a decoration.
 *
 * Chosen against four others by drawing the whole rail at the 17px it paints and looking
 * at the column, which is the only way this particular mistake shows itself. `Rows3` was
 * the first choice and is the one that fails there: a rounded box with two rules inside
 * it sits three entries above `CreditCard`, a rounded box with one, and in a list the
 * reader is choosing from, the two nearest neighbours are the pair that must not
 * rhyme. `Boxes` is the busiest glyph of the nine at that size and says packages;
 * `GalleryVerticalEnd` is a third rounded box; `SquareStack` is two vague offset squares
 * and repeats the stack of `Layers` one entry above. This is the only drawing in the
 * rail with an open left spine and no closed body, so nothing else in the column reads
 * like it. Against `List`, which is /transactions in the sidebar: that one is a column
 * of round bullets beside three dashes of equal length, and this one has no bullets and
 * no dash the same length as its neighbour.
 */
export const IconLines = make(ListTree);
export const IconLock = make(Lock);

/**
 * Projections, in the sidebar: what the figures become further out, not what they
 * have done. Chosen against three others at the size the sidebar actually paints
 * (18px, looked at as pixels rather than assumed). `LineChart` and `Sunrise` both
 * lose their subject there: the first is a second rising line two rows under
 * `TrendingUp`, the second reduces its rays to loose specks. `Milestone` is a pole
 * with a banner, which is the flag /objectifs already flies. The telescope keeps a
 * whole silhouette at 18px, and it sits bottom-heavy on its tripod where
 * `TrendingUp` next door is a thin open zigzag, so the two do not trade places at
 * a glance.
 */
export const IconTelescope = make(Telescope);

/**
 * One drawing per account category, for the cards of the accounts screen.
 *
 * They replace a coloured dot, which said only "a category" and left the colour to carry
 * the whole of the meaning. Each one is picked for what the category holds; the colour
 * stays where it is still doing work, on the bar under the figure.
 *
 * Two of them are the second choice on purpose, because the sidebar spent the obvious one
 * first: `Home` is /immobilier and `PiggyBank` is /budget, and an icon that means
 * "Immobilier" in the menu cannot mean "Immobilier" on a card while the menu entry is on
 * screen beside it. So a property is `Building2`, and a livret is the thing the French
 * word names, a ring-bound notebook. `categoryIcons.test.tsx` refuses the next collision,
 * over the drawings themselves rather than the export names.
 *
 * All nine were looked at as pixels at the 17px the card paints, not picked off a name.
 * That is what ruled out `Vault` for the livret, the first choice here: its strongbox
 * reduces to a square with a cross in it, which reads as something struck through.
 *
 * `Landmark` is not new here: it is the mortgage simulator's icon, so this product
 * already spends it on "a bank loan", which is what the Prêts / passifs category is.
 */
const IconCandlestick = make(ChartCandlestick);
const IconCreditCard = make(CreditCard);
const IconPassbook = make(Notebook);
const IconBitcoin = make(Bitcoin);
const IconHandCoins = make(HandCoins);
const IconBuilding = make(Building2);
const IconGem = make(Gem);
const IconShapes = make(Shapes);

/**
 * Which drawing belongs to which category, keyed exactly like `CATEGORY_COLOR` in
 * `lib/assetClasses.ts`. `categoryIcons.test.tsx` holds the two together, so a category
 * added to one and not the other reddens the gate instead of drawing a name with a gap
 * before it.
 *
 * It lives here rather than beside the colours because this is where lucide is imported:
 * `lib/` reaching into `components/` for a value would be the wrong way round.
 */
export const CATEGORY_ICON: Record<string, AppIcon> = {
  investissement: IconCandlestick,
  courant: IconCreditCard,
  livret: IconPassbook,
  crypto: IconBitcoin,
  crowdlending: IconHandCoins,
  immobilier: IconBuilding,
  objets: IconGem,
  passif: IconLandmark,
  autre: IconShapes,
};
