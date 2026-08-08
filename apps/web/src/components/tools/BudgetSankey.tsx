import { useMemo, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ResponsiveContainer, Sankey, Tooltip } from 'recharts';
import { formatEur } from '../../lib/format';
import { usePersistentState } from '../../lib/usePersistentState';
import { Card, Chip } from '../ui';
import { IconDownload, IconPlus, IconTrash } from '../icons';
import { PALETTE } from '../../lib/assetClasses';

interface Item {
  id: string;
  name: string;
  amount: number;
}
interface Group {
  id: string;
  name: string;
  items: Item[];
}

let counter = 0;
const uid = () => `n${counter++}`;

// Default demo data, built from the active locale so the seed labels are localized.
function buildSeeds(t: (k: string) => string) {
  const income: Item[] = [{ id: uid(), name: t('budget.seed.salary'), amount: 2500 }];
  const invest: Item[] = [
    { id: uid(), name: t('budget.seed.stocks'), amount: 200 },
    { id: uid(), name: t('budget.seed.assuranceVie'), amount: 200 },
  ];
  const expenses: Group[] = [
    {
      id: uid(),
      name: t('budget.seed.housing'),
      items: [
        { id: uid(), name: t('budget.seed.rent'), amount: 500 },
        { id: uid(), name: t('budget.seed.charges'), amount: 120 },
      ],
    },
    {
      id: uid(),
      name: t('budget.seed.dailyLife'),
      items: [
        { id: uid(), name: t('budget.seed.groceries'), amount: 300 },
        { id: uid(), name: t('budget.seed.restaurants'), amount: 100 },
      ],
    },
    {
      id: uid(),
      name: t('budget.seed.subscriptions'),
      items: [
        { id: uid(), name: t('budget.seed.internet'), amount: 50 },
        { id: uid(), name: t('budget.seed.sport'), amount: 20 },
      ],
    },
  ];
  return { income, invest, expenses };
}

type Tab = 'income' | 'investments' | 'expenses';
/**
 * The four nodes this diagram names, in four colours no palette makes equal.
 *
 * `--brand` used to carry two of them, so the budget trunk and the leftover were one
 * colour in all twenty-four palettes, and it also equals `--c-cash` in four of them
 * (tokyo-night dark, catppuccin dark, github light and dark), which put the income
 * nodes in that same colour too: three of the four names, one hue. `--brand` is the
 * product's own accent, on buttons and links; a data node is not the product speaking,
 * so none of these reach for it any more. The trunk takes the neutral residual grey
 * because it is a sum and not a category; the leftover takes the savings-book hue,
 * which is where money not spent goes.
 *
 * `PALETTE` rotates over the expense groups underneath, so any colour named here has to
 * come out of that rotation or a group will wear a named node's colour. It is filtered
 * rather than offset: `PALETTE[(gi + 2) % ...]` was that same intent written as a
 * number, and it skipped the first two entries while `--c-crypto` at index 3 went on
 * landing on the second group, next to the investment bucket it matched exactly.
 * `tokenRoles.test.ts` measures the whole set against index.css.
 */
const COL_INCOME = 'var(--c-cash)';
const COL_BUDGET = 'var(--c-other)';
const COL_INVEST = 'var(--c-crypto)';
const COL_REMAINDER = 'var(--c-livret)';
const NAMED_COLORS = [COL_INCOME, COL_BUDGET, COL_INVEST, COL_REMAINDER];
const GROUP_PALETTE = PALETTE.filter((c) => !NAMED_COLORS.includes(c));

// The badlen:outils:budget:* storage keys keep their original French spelling:
// they hold a budget the user already entered, and renaming a key would lose it.
export function BudgetSankey() {
  const { t } = useTranslation('tools');
  const seedsRef = useRef<{ income: Item[]; invest: Item[]; expenses: Group[] } | null>(null);
  if (!seedsRef.current) seedsRef.current = buildSeeds(t);
  const seeds = seedsRef.current;
  const [tab, setTab] = useState<Tab>('income');
  const [income, setIncome] = usePersistentState<Item[]>(
    'badlen:outils:budget:revenus',
    seeds.income,
  );
  const [invest, setInvest] = usePersistentState<Item[]>(
    'badlen:outils:budget:invest',
    seeds.invest,
  );
  const [expenses, setExpenses] = usePersistentState<Group[]>(
    'badlen:outils:budget:depenses',
    seeds.expenses,
  );
  const chartRef = useRef<HTMLDivElement>(null);

  const incomeTotal = income.reduce((s, r) => s + r.amount, 0);
  const investTotal = invest.reduce((s, r) => s + r.amount, 0);
  const expensesTotal = expenses.reduce((s, g) => s + g.items.reduce((t, i) => t + i.amount, 0), 0);
  const remainder = incomeTotal - investTotal - expensesTotal;
  const savingsRate = incomeTotal > 0 ? Math.round((investTotal / incomeTotal) * 100) : 0;
  const savingsPossible =
    incomeTotal > 0 ? Math.round(((incomeTotal - expensesTotal) / incomeTotal) * 100) : 0;

  const sankey = useMemo(() => {
    const nodes: Array<{ name: string; color: string }> = [];
    const links: Array<{ source: number; target: number; value: number }> = [];
    const add = (name: string, color: string) => nodes.push({ name, color }) - 1;

    // Node insertion order drives the vertical stacking (we disable the Sankey
    // relaxation with iterations=0), so add each parent immediately followed by
    // its children to keep groups contiguous (leftover, expenses, investments).
    const incomeIdx = income.map((r) => add(r.name, COL_INCOME));
    const budgetIdx = add(t('budget.node.budget'), COL_BUDGET);
    income.forEach((r, i) => {
      if (r.amount > 0) links.push({ source: incomeIdx[i]!, target: budgetIdx, value: r.amount });
    });

    if (remainder > 0)
      links.push({
        source: budgetIdx,
        target: add(t('budget.node.remainder'), COL_REMAINDER),
        value: remainder,
      });

    expenses.forEach((g, gi) => {
      const total = g.items.reduce((t, i) => t + i.amount, 0);
      if (total <= 0) return;
      const color = GROUP_PALETTE[gi % GROUP_PALETTE.length]!;
      const catIdx = add(g.name, color);
      links.push({ source: budgetIdx, target: catIdx, value: total });
      g.items.forEach((it) => {
        if (it.amount > 0)
          links.push({ source: catIdx, target: add(it.name, color), value: it.amount });
      });
    });

    if (investTotal > 0) {
      const bucketIdx = add(t('budget.node.invest'), COL_INVEST);
      links.push({ source: budgetIdx, target: bucketIdx, value: investTotal });
      invest.forEach((it) => {
        if (it.amount > 0)
          links.push({ source: bucketIdx, target: add(it.name, COL_INVEST), value: it.amount });
      });
    }

    return { nodes, links };
  }, [income, invest, expenses, investTotal, remainder, t]);

  const canRender = sankey.links.length > 0;

  return (
    <Card className="animate-rise">
      <div className="mb-5 flex justify-center">
        <div className="flex gap-1 rounded-full border border-line bg-surface p-1">
          {(['income', 'investments', 'expenses'] as Tab[]).map((tk) => (
            <Chip key={tk} active={tk === tab} onClick={() => setTab(tk)} className="capitalize">
              {t(`budget.tab.${tk}`)}
            </Chip>
          ))}
        </div>
      </div>

      <div className="mx-auto mb-5 max-w-xl">
        {tab === 'income' && (
          <FlatEditor items={income} setItems={setIncome} addLabel={t('budget.add.income')} />
        )}
        {tab === 'investments' && (
          <FlatEditor items={invest} setItems={setInvest} addLabel={t('budget.add.investment')} />
        )}
        {tab === 'expenses' && <GroupEditor groups={expenses} setGroups={setExpenses} />}
      </div>

      <p className="mx-auto max-w-2xl border-y border-line py-4 text-center text-sm leading-relaxed text-ink-soft">
        <Trans
          t={t}
          i18nKey="budget.summary"
          values={{
            rate: savingsRate,
            possible: savingsPossible,
            income: formatEur(incomeTotal),
            expenses: formatEur(expensesTotal),
            invest: formatEur(investTotal),
            left: formatEur(Math.max(0, remainder)),
          }}
          components={{ b: <b className="text-ink" /> }}
        />
      </p>

      {/* Horizontal scroll on small screens: the wide label margins need room,
          so the Sankey keeps a minimum width instead of collapsing/overlapping. */}
      <div className="mt-5 overflow-x-auto">
        <div ref={chartRef} className="h-96 min-w-[36rem] bg-surface">
          {canRender ? (
            <ResponsiveContainer width="100%" height="100%">
              <Sankey
                data={sankey}
                nodePadding={26}
                nodeWidth={12}
                sort={false}
                linkCurvature={0.5}
                margin={{ top: 10, right: 140, bottom: 10, left: 90 }}
                node={<SankeyNode />}
                link={<SankeyLink />}
              >
                <Tooltip content={<SankeyTooltip />} />
              </Sankey>
            </ResponsiveContainer>
          ) : (
            <p className="grid h-full place-items-center text-sm text-ink-faint">
              {t('budget.empty')}
            </p>
          )}
        </div>
      </div>

      <div className="mt-5 flex justify-center">
        <button
          onClick={() => exportChart(chartRef.current)}
          className="inline-flex items-center gap-2 rounded-full border border-line-strong px-4 py-2 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink"
        >
          <IconDownload width={16} height={16} /> {t('budget.export')}
        </button>
      </div>
    </Card>
  );
}

/* ---- editors ---- */

function Row({
  item,
  onChange,
  onDelete,
}: {
  item: Item;
  onChange: (i: Item) => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation('tools');
  return (
    <div className="flex items-center gap-2 border-b border-line py-2 last:border-0">
      <input
        value={item.name}
        aria-label={t('budget.aria.itemName')}
        onChange={(e) => onChange({ ...item, name: e.target.value })}
        className="flex-1 bg-transparent text-sm text-ink focus:outline-none"
      />
      <input
        type="number"
        value={item.amount}
        aria-label={t('budget.aria.amount', { name: item.name })}
        onChange={(e) => onChange({ ...item, amount: Math.max(0, Number(e.target.value)) })}
        className="no-spinner tnum w-24 bg-transparent text-right text-sm text-ink focus:outline-none"
      />
      <span className="text-sm text-ink-faint">€</span>
      <button
        onClick={onDelete}
        aria-label={t('budget.aria.delete')}
        className="text-ink-faint hover:text-negative"
      >
        <IconTrash width={15} height={15} />
      </button>
    </div>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="mt-1 inline-flex items-center gap-1.5 text-sm text-brand hover:underline"
    >
      <IconPlus width={15} height={15} /> {label}
    </button>
  );
}

function FlatEditor({
  items,
  setItems,
  addLabel,
}: {
  items: Item[];
  setItems: (i: Item[]) => void;
  addLabel: string;
}) {
  const { t } = useTranslation('tools');
  return (
    <Card className="!p-4">
      {items.map((it) => (
        <Row
          key={it.id}
          item={it}
          onChange={(n) => setItems(items.map((x) => (x.id === it.id ? n : x)))}
          onDelete={() => setItems(items.filter((x) => x.id !== it.id))}
        />
      ))}
      <AddButton
        label={addLabel}
        onClick={() => setItems([...items, { id: uid(), name: t('budget.newItem'), amount: 0 }])}
      />
    </Card>
  );
}

function GroupEditor({ groups, setGroups }: { groups: Group[]; setGroups: (g: Group[]) => void }) {
  const { t } = useTranslation('tools');
  const patch = (id: string, fn: (g: Group) => Group) =>
    setGroups(groups.map((g) => (g.id === id ? fn(g) : g)));
  return (
    <div className="flex flex-col gap-4">
      {groups.map((g) => (
        <Card key={g.id} className="!p-4">
          <input
            value={g.name}
            aria-label={t('budget.aria.groupName')}
            onChange={(e) => patch(g.id, (x) => ({ ...x, name: e.target.value }))}
            className="mb-2 w-full bg-transparent font-display text-lg tracking-tight text-ink focus:outline-none"
          />
          {g.items.map((it) => (
            <Row
              key={it.id}
              item={it}
              onChange={(n) =>
                patch(g.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === it.id ? n : y)) }))
              }
              onDelete={() =>
                patch(g.id, (x) => ({ ...x, items: x.items.filter((y) => y.id !== it.id) }))
              }
            />
          ))}
          <AddButton
            label={t('budget.add.expense')}
            onClick={() =>
              patch(g.id, (x) => ({
                ...x,
                items: [...x.items, { id: uid(), name: t('budget.newItem'), amount: 0 }],
              }))
            }
          />
        </Card>
      ))}
      <AddButton
        label={t('budget.add.category')}
        onClick={() =>
          setGroups([...groups, { id: uid(), name: t('budget.newCategory'), items: [] }])
        }
      />
    </div>
  );
}

/* ---- sankey renderers ---- */

interface NodeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  index?: number;
  payload?: { name: string; value: number; color?: string };
  containerWidth?: number;
}
function SankeyNode({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  payload,
  containerWidth = 0,
}: NodeProps) {
  const color = payload?.color ?? 'var(--c-other)';
  const leftHalf = x < containerWidth / 2;
  const tx = leftHalf ? x + width + 6 : x - 6;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={2} fill={color} />
      <text
        x={tx}
        y={y + height / 2}
        textAnchor={leftHalf ? 'start' : 'end'}
        dominantBaseline="middle"
        fontSize={11}
        fill="var(--ink)"
      >
        <tspan fontWeight={500}>{payload?.name}</tspan>
        <tspan fill="var(--ink-faint)"> {formatEur(payload?.value ?? 0, { compact: true })}</tspan>
      </text>
    </g>
  );
}

interface LinkProps {
  sourceX?: number;
  targetX?: number;
  sourceY?: number;
  targetY?: number;
  sourceControlX?: number;
  targetControlX?: number;
  linkWidth?: number;
  index?: number;
  payload?: { target: { color?: string } };
}
function SankeyLink({
  sourceX = 0,
  targetX = 0,
  sourceY = 0,
  targetY = 0,
  sourceControlX = 0,
  targetControlX = 0,
  linkWidth = 0,
  payload,
}: LinkProps) {
  const color = payload?.target?.color ?? 'var(--ink-faint)';
  return (
    <path
      d={`M${sourceX},${sourceY} C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`}
      fill="none"
      stroke={color}
      strokeWidth={Math.max(1, linkWidth)}
      strokeOpacity={0.28}
    />
  );
}

function SankeyTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{
    payload: {
      name?: string;
      value?: number;
      source?: { name: string };
      target?: { name: string };
    };
  }>;
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  const label = p.source && p.target ? `${p.source.name} → ${p.target.name}` : p.name;
  return (
    <div className="rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3 py-2 text-xs shadow-[var(--shadow-card)]">
      <span className="text-ink-soft">{label} · </span>
      <span className="tnum font-medium text-ink">{formatEur(p.value ?? 0)}</span>
    </div>
  );
}

/* ---- export ---- */

function exportChart(container: HTMLDivElement | null) {
  const svg = container?.querySelector('svg');
  if (!svg) return;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const styles = getComputedStyle(document.documentElement);
  // Inline the CSS variables the SVG references so the export is self-contained.
  const resolve = (v: string) =>
    v.replace(
      /var\((--[a-z0-9-]+)\)/gi,
      (_, name: string) => styles.getPropertyValue(name).trim() || '#000',
    );
  clone.querySelectorAll('*').forEach((el) => {
    for (const attr of ['fill', 'stroke']) {
      const val = el.getAttribute(attr);
      if (val && val.includes('var(')) el.setAttribute(attr, resolve(val));
    }
  });
  const rect = svg.getBoundingClientRect();
  clone.setAttribute('width', String(rect.width));
  clone.setAttribute('height', String(rect.height));
  const xml = new XMLSerializer().serializeToString(clone);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = rect.width * 2;
    canvas.height = rect.height * 2;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = styles.getPropertyValue('--surface').trim() || '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(2, 2);
    ctx.drawImage(img, 0, 0);
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = 'budget-badlen.png';
    a.click();
  };
  img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(xml)));
}
