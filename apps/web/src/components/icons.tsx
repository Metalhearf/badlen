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
  EllipsisVertical,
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
  Scale,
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
  Funnel,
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
  Lock,
  ReceiptEuro,
  Columns3,
  Grid3x3,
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
/**
 * "More actions", which is what the account button at the foot of the sidebar opens.
 * Not the cog: Réglages is only one of the entries it offers.
 */
export const IconMore = make(EllipsisVertical);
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
/** The simulator that weighs a salary against the price index. */
export const IconScale = make(Scale);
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
 * The second reading of the wealth curve. A closed, filled outline against the open
 * zigzag of `IconLineChart` beside it: one is a line, the other a surface.
 */
export const IconChartArea = make(ChartArea);

/**
 * The wealth drawn as one band cut into its pockets: a rectangle with two dividers, which
 * is the drawing itself at glyph size.
 */
export const IconBand = make(Columns3);

/**
 * The wealth drawn as a hundred squares, against `IconGrid`'s four: the pair has to say
 * which of the two tilings is which at 16px, and the count is the only difference between
 * them that survives that size.
 */
export const IconFineGrid = make(Grid3x3);

/**
 * The Monte Carlo simulator. Dice rather than another chart glyph: every neighbour in
 * that rail is already a curve, a bar or a percent sign.
 */
export const IconDice = make(Dices);

/**
 * The gross-to-net calculator. A receipt with a euro on it, because what the tool draws
 * is a payslip: a column of lines and what is left at the bottom.
 */
export const IconPayslip = make(ReceiptEuro);
/**
 * Next to the link to the repository. lucide leaves brand logos out on purpose, so
 * there is no GitHub mark to use; a fork says the half the label does not, that the
 * repository is one the reader can take a copy of.
 */
export const IconGitFork = make(GitFork);

/**
 * The two-factor state of an account, in the admin user list. The outlines themselves
 * differ, not just a mark inside them, so the two states stay apart in greyscale and
 * for a reader who cannot separate green from red.
 */
export const IconShieldCheck = make(ShieldCheck);
export const IconShieldOff = make(ShieldOff);

/**
 * The annotation a reader writes on one operation. A sheet with a folded corner, the one
 * shape in the set that says "added by hand" rather than "a field".
 */
export const IconNote = make(StickyNote);

/** The search over the operations. Decoration inside the box, never a target. */
export const IconSearch = make(Search);

/** The category filter of the dashboard. Decoration: the button carries the name. */
export const IconFunnel = make(Funnel);

/**
 * What a table of icons hands out: a drawing, at whatever size and colour the caller
 * paints it. Narrower than `LucideProps` so a caller cannot set a viewBox, and wider than
 * the size alone, because an icon drawn beside the word it repeats needs `aria-hidden`.
 */
export type AppIcon = ComponentType<{
  width?: number;
  height?: number;
  className?: string;
  'aria-hidden'?: boolean;
}>;

export const IconLock = make(Lock);

/**
 * Projections, in the sidebar: what the figures become further out, not what they have
 * done. Bottom-heavy on its tripod where `TrendingUp` next door is a thin open zigzag, so
 * the two do not trade places at the 18px the sidebar paints.
 */
export const IconTelescope = make(Telescope);

/**
 * One drawing per account category, for the cards of the accounts screen.
 *
 * Two of them are the second choice because the sidebar spent the obvious one first: an
 * icon that means "Immobilier" in the menu cannot mean "Immobilier" on a card while the
 * menu entry is on screen beside it. `categoryIcons.test.tsx` refuses the next collision,
 * over the drawings themselves rather than the export names.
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
 * `lib/assetClasses.ts`; `categoryIcons.test.tsx` holds the two together.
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
  // The drawing the "Complete my wealth" hub already gives an SCPI tile.
  papier: IconPie,
  objets: IconGem,
  passif: IconLandmark,
  autre: IconShapes,
};
