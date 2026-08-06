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
  ArchiveRestore,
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
export const IconArchiveRestore = make(ArchiveRestore);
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
