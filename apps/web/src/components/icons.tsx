import type { ComponentType } from 'react';
import {
  LayoutDashboard,
  Bell,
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
  Unlink,
  UserRound,
  Tags,
  Palette,
  Database,
  Wrench,
  CalendarSync,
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
  Globe,
  Sparkles,
  FileText,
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
  Milestone,
  Cake,
  Baby,
  Heart,
  HeartHandshake,
  HeartCrack,
  Flower2,
  Gift,
  GraduationCap,
  School,
  Briefcase,
  CirclePause,
  Rocket,
  Medal,
  BadgeEuro,
  Armchair,
  BadgeCheck,
  Truck,
  KeyRound,
  House,
  Handshake,
  Hammer,
  Car,
  Package,
  ShoppingBag,
  Hourglass,
  CircleDot,
  Users,
  PartyPopper,
  Smartphone,
  Receipt,
  Ticket,
  Laptop,
  HeartPulse,
  ShoppingCart,
  Plane,
  Banknote,
  Sprout,
  LifeBuoy,
  CalendarDays,
  Flame,
  Ruler,
  Link,
  Leaf,
  TreeDeciduous,
  Undo2,
  ArrowLeftRight,
  Tag,
  CircleDashed,
  ChevronRight,
  Check,
  Vault,
  type LucideProps,
  Printer,
  Scissors,
  FileUp,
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
export const IconPrinter = make(Printer);
export const IconScissors = make(Scissors);
export const IconPlus = make(Plus);
export const IconCaretUp = make(ChevronUp);
export const IconRefresh = make(RefreshCw);
export const IconUnlink = make(Unlink);
export const IconUserRound = make(UserRound);
export const IconKeyRound = make(KeyRound);
export const IconTags = make(Tags);
export const IconPalette = make(Palette);
export const IconDatabase = make(Database);
export const IconWrench = make(Wrench);
export const IconHeartHandshake = make(HeartHandshake);
export const IconCalendarSync = make(CalendarSync);
export const IconBell = make(Bell);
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
/** One per concept of the Learn page, in the order of `learn.json`. */
export const CONCEPT_ICONS = [
  make(Sprout),
  make(Coins),
  IconPie,
  IconTrendDown,
  make(Package),
  make(LifeBuoy),
  make(Hourglass),
  make(CalendarDays),
  IconScale,
  make(Receipt),
  make(Flame),
  IconLineChart,
  make(Ruler),
  IconHome,
  make(Users),
  make(Link),
];
/** The path's four tiers: a growing thing, then the trophy that closes it. */
export const TIER_ICONS = [make(Sprout), make(Leaf), make(TreeDeciduous), IconTrophy];
export const IconBarChart = make(BarChart3);
export const IconLandmark = make(Landmark);
export const IconAlert = make(AlertTriangle);
export const IconCheck = make(CircleCheck);
export const IconWallet = make(Wallet);
export const IconCoins = make(Coins);
export const IconCircle = make(Circle);
export const IconArrowUpRight = make(ArrowUpRight);
export const IconGlobe = make(Globe);
export const IconSparkles = make(Sparkles);
/** Octicons "mark-github" (MIT). Lucide ships no brand marks; a fill, so drawn at 16 to weigh like its strokes. */
export function IconGitHub({ size = 16, ...props }: LucideProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      {...props}
    >
      <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
    </svg>
  );
}
export const IconFileText = make(FileText);
export const IconFileUp = make(FileUp);

/**
 * The second reading of the wealth curve. A closed, filled outline against the open
 * zigzag of `IconLineChart` beside it: one is a line, the other a surface.
 */
export const IconChartArea = make(ChartArea);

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
  // The drawing the "Complete your wealth" hub already gives an SCPI tile.
  papier: IconPie,
  objets: IconGem,
  passif: IconLandmark,
  autre: IconShapes,
};

/**
 * One drawing per family of the default category tree, keyed by `seedKey` like
 * `FAMILY_COLOR` in `lib/categoryTree.ts`; `categoryFamilies.test.tsx` holds the two together.
 */
export const FAMILY_ICON: Record<string, AppIcon> = {
  'abonnements-et-telephonie': make(Smartphone),
  'auto-et-moto': make(Car),
  'cadeaux-et-solidarite': make(Gift),
  'education-et-famille': make(GraduationCap),
  'emprunts-hors-immobilier': IconHandCoins,
  'frais-professionnels': make(Briefcase),
  'impots-et-taxes': make(Receipt),
  logement: make(House),
  'loisirs-et-sorties': make(Ticket),
  numerique: make(Laptop),
  sante: make(HeartPulse),
  'services-financiers-et-professionnels': IconLandmark,
  'vie-quotidienne': make(ShoppingCart),
  'voyages-et-transports': make(Plane),
  revenus: make(Banknote),
  'revenus-du-patrimoine': make(Sprout),
  remboursements: make(Undo2),
  'epargne-et-placements': make(Vault),
  'mouvements-internes': make(ArrowLeftRight),
};
/** A family the reader created, which the default tree has no drawing for. */
export const IconFamily = make(Tag);
export const IconUncategorized = make(CircleDashed);
export const IconChevronRight = make(ChevronRight);
export const IconTick = make(Check);
export const IconPhone = make(Smartphone);
export const IconComputer = make(Laptop);

/** Journey, in the sidebar: a signpost, which no other entry draws. */
export const IconMilestone = make(Milestone);

/**
 * One drawing per timeline type and per lane. Neutral ink only: the `--c-*` hues already
 * name the asset classes drawn on the same charts, so a lane is told by its drawing.
 */
const TIMELINE_ICON_BY_TYPE: Record<string, AppIcon> = {
  'family.birth': make(Cake),
  'family.child_birth': make(Baby),
  'family.adoption': make(Baby),
  'family.pacs': make(HeartHandshake),
  'family.marriage': make(Heart),
  'family.separation': make(HeartCrack),
  'family.bereavement': make(Flower2),
  'family.inheritance': make(Gift),
  'family.donation': make(Gift),
  'family.donation_renewal': make(Gift),
  'family.majority': make(PartyPopper),
  'work.studies': make(GraduationCap),
  'work.apprenticeship': make(School),
  'work.job': make(Briefcase),
  'work.unemployment': make(CirclePause),
  'work.business': make(Rocket),
  'work.promotion': make(Medal),
  'work.raise': make(BadgeEuro),
  'work.retirement': make(Armchair),
  'work.full_rate': make(BadgeCheck),
  'housing.move': make(Truck),
  'housing.rental': make(KeyRound),
  'housing.purchase': make(House),
  'housing.sale': make(Handshake),
  'housing.works': make(Hammer),
  'purchase.car': make(Car),
  'purchase.equipment': make(Package),
  'purchase.other': make(ShoppingBag),
  'credit.loan': IconLandmark,
  'account.opened': IconWallet,
  'account.closed': IconArchive,
  'tax.pea': make(Hourglass),
  'tax.av': make(Hourglass),
  'tax.property_gain_income': make(Hourglass),
  'tax.property_gain_social': make(Hourglass),
  'goal.due': IconFlag,
};

export const TIMELINE_CATEGORY_ICON: Record<string, AppIcon> = {
  family: make(Users),
  work: TIMELINE_ICON_BY_TYPE['work.job']!,
  housing: TIMELINE_ICON_BY_TYPE['housing.purchase']!,
  purchase: TIMELINE_ICON_BY_TYPE['purchase.other']!,
  credit: IconLandmark,
  account: TIMELINE_ICON_BY_TYPE['account.opened']!,
  tax: TIMELINE_ICON_BY_TYPE['tax.pea']!,
  goal: IconFlag,
  other: make(CircleDot),
};

/** The drawing of a timeline type, or its lane's for a type this build does not know. */
export function timelineIcon(type: string): AppIcon {
  return (
    TIMELINE_ICON_BY_TYPE[type] ??
    TIMELINE_CATEGORY_ICON[type.split('.')[0] ?? ''] ??
    TIMELINE_CATEGORY_ICON.other!
  );
}
