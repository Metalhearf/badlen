import { useMemo, useRef, useState } from 'react';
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

const START_REVENUS: Item[] = [{ id: uid(), name: 'Salaire', amount: 2500 }];
const START_INVEST: Item[] = [
  { id: uid(), name: 'Actions', amount: 200 },
  { id: uid(), name: 'Assurance vie', amount: 200 },
];
const START_DEPENSES: Group[] = [
  { id: uid(), name: 'Logement', items: [
    { id: uid(), name: 'Loyer', amount: 500 },
    { id: uid(), name: 'Charges', amount: 120 },
  ] },
  { id: uid(), name: 'Vie quotidienne', items: [
    { id: uid(), name: 'Courses', amount: 300 },
    { id: uid(), name: 'Restaurants', amount: 100 },
  ] },
  { id: uid(), name: 'Abonnements', items: [
    { id: uid(), name: 'Internet / Téléphone', amount: 50 },
    { id: uid(), name: 'Sport', amount: 20 },
  ] },
];

type Tab = 'revenus' | 'investissements' | 'depenses';
const COL_REVENU = 'var(--c-cash)';
const COL_BUDGET = 'var(--brand)';
const COL_INVEST = 'var(--c-crypto)';
const COL_RESTE = 'var(--brand)';

export function BudgetSankey() {
  const [tab, setTab] = useState<Tab>('revenus');
  const [revenus, setRevenus] = usePersistentState<Item[]>('badlen:outils:budget:revenus', START_REVENUS);
  const [invest, setInvest] = usePersistentState<Item[]>('badlen:outils:budget:invest', START_INVEST);
  const [depenses, setDepenses] = usePersistentState<Group[]>('badlen:outils:budget:depenses', START_DEPENSES);
  const chartRef = useRef<HTMLDivElement>(null);

  const revenusTotal = revenus.reduce((s, r) => s + r.amount, 0);
  const investTotal = invest.reduce((s, r) => s + r.amount, 0);
  const depensesTotal = depenses.reduce((s, g) => s + g.items.reduce((t, i) => t + i.amount, 0), 0);
  const reste = revenusTotal - investTotal - depensesTotal;
  const savingsRate = revenusTotal > 0 ? Math.round((investTotal / revenusTotal) * 100) : 0;
  const savingsPossible = revenusTotal > 0 ? Math.round(((revenusTotal - depensesTotal) / revenusTotal) * 100) : 0;

  const sankey = useMemo(() => {
    const nodes: Array<{ name: string; color: string }> = [];
    const links: Array<{ source: number; target: number; value: number }> = [];
    const add = (name: string, color: string) => nodes.push({ name, color }) - 1;

    // Node insertion order drives the vertical stacking (we disable the Sankey
    // relaxation with iterations=0), so add each parent immediately followed by
    // its children to keep groups contiguous: Reste, dépenses…, investissements.
    const revIdx = revenus.map((r) => add(r.name, COL_REVENU));
    const budgetIdx = add('Budget', COL_BUDGET);
    revenus.forEach((r, i) => {
      if (r.amount > 0) links.push({ source: revIdx[i]!, target: budgetIdx, value: r.amount });
    });

    if (reste > 0) links.push({ source: budgetIdx, target: add('Reste disponible', COL_RESTE), value: reste });

    depenses.forEach((g, gi) => {
      const total = g.items.reduce((t, i) => t + i.amount, 0);
      if (total <= 0) return;
      const color = PALETTE[(gi + 2) % PALETTE.length]!;
      const catIdx = add(g.name, color);
      links.push({ source: budgetIdx, target: catIdx, value: total });
      g.items.forEach((it) => {
        if (it.amount > 0) links.push({ source: catIdx, target: add(it.name, color), value: it.amount });
      });
    });

    if (investTotal > 0) {
      const bucketIdx = add('Investissements mensuels', COL_INVEST);
      links.push({ source: budgetIdx, target: bucketIdx, value: investTotal });
      invest.forEach((it) => {
        if (it.amount > 0) links.push({ source: bucketIdx, target: add(it.name, COL_INVEST), value: it.amount });
      });
    }

    return { nodes, links };
  }, [revenus, invest, depenses, investTotal, reste]);

  const canRender = sankey.links.length > 0;

  return (
    <Card className="animate-rise">
      <div className="mb-5 flex justify-center">
        <div className="flex gap-1 rounded-full border border-line bg-surface p-1">
          {(['revenus', 'investissements', 'depenses'] as Tab[]).map((t) => (
            <Chip key={t} active={t === tab} onClick={() => setTab(t)} className="capitalize">
              {t === 'depenses' ? 'Dépenses' : t.charAt(0).toUpperCase() + t.slice(1)}
            </Chip>
          ))}
        </div>
      </div>

      <div className="mx-auto mb-5 max-w-xl">
        {tab === 'revenus' && (
          <FlatEditor items={revenus} setItems={setRevenus} addLabel="Ajouter une source de revenu" />
        )}
        {tab === 'investissements' && (
          <FlatEditor items={invest} setItems={setInvest} addLabel="Ajouter un investissement" />
        )}
        {tab === 'depenses' && <GroupEditor groups={depenses} setGroups={setDepenses} />}
      </div>

      <p className="mx-auto max-w-2xl border-y border-line py-4 text-center text-sm leading-relaxed text-ink-soft">
        Votre taux d'épargne est de <b className="text-ink">{savingsRate} %</b> (taux d'épargne possible :{' '}
        <b className="text-ink">{savingsPossible} %</b>). Vous avez un revenu total de{' '}
        <b className="text-ink">{formatEur(revenusTotal)}</b>, des dépenses de{' '}
        <b className="text-ink">{formatEur(depensesTotal)}</b> et investissez{' '}
        <b className="text-ink">{formatEur(investTotal)}</b> tous les mois, il vous reste{' '}
        <b className="text-ink">{formatEur(Math.max(0, reste))}</b> disponible.
      </p>

      <div ref={chartRef} className="mt-5 h-96 bg-surface">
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
            Ajoutez des montants pour visualiser votre budget.
          </p>
        )}
      </div>

      <div className="mt-5 flex justify-center">
        <button
          onClick={() => exportChart(chartRef.current)}
          className="inline-flex items-center gap-2 rounded-full border border-line-strong px-4 py-2 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink"
        >
          <IconDownload width={16} height={16} /> Exporter le graphique
        </button>
      </div>
    </Card>
  );
}

/* ---- editors ---- */

function Row({ item, onChange, onDelete }: { item: Item; onChange: (i: Item) => void; onDelete: () => void }) {
  return (
    <div className="flex items-center gap-2 border-b border-line py-2 last:border-0">
      <input
        value={item.name}
        aria-label="Nom du poste"
        onChange={(e) => onChange({ ...item, name: e.target.value })}
        className="flex-1 bg-transparent text-sm text-ink focus:outline-none"
      />
      <input
        type="number"
        value={item.amount}
        aria-label={`Montant · ${item.name}`}
        onChange={(e) => onChange({ ...item, amount: Math.max(0, Number(e.target.value)) })}
        className="no-spinner tnum w-24 bg-transparent text-right text-sm text-ink focus:outline-none"
      />
      <span className="text-sm text-ink-faint">€</span>
      <button onClick={onDelete} aria-label="Supprimer" className="text-ink-faint hover:text-negative">
        <IconTrash width={15} height={15} />
      </button>
    </div>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="mt-1 inline-flex items-center gap-1.5 text-sm text-brand hover:underline">
      <IconPlus width={15} height={15} /> {label}
    </button>
  );
}

function FlatEditor({ items, setItems, addLabel }: { items: Item[]; setItems: (i: Item[]) => void; addLabel: string }) {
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
      <AddButton label={addLabel} onClick={() => setItems([...items, { id: uid(), name: 'Nouveau', amount: 0 }])} />
    </Card>
  );
}

function GroupEditor({ groups, setGroups }: { groups: Group[]; setGroups: (g: Group[]) => void }) {
  const patch = (id: string, fn: (g: Group) => Group) => setGroups(groups.map((g) => (g.id === id ? fn(g) : g)));
  return (
    <div className="flex flex-col gap-4">
      {groups.map((g) => (
        <Card key={g.id} className="!p-4">
          <input
            value={g.name}
            aria-label="Nom du groupe"
            onChange={(e) => patch(g.id, (x) => ({ ...x, name: e.target.value }))}
            className="mb-2 w-full bg-transparent font-display text-lg tracking-tight text-ink focus:outline-none"
          />
          {g.items.map((it) => (
            <Row
              key={it.id}
              item={it}
              onChange={(n) => patch(g.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === it.id ? n : y)) }))}
              onDelete={() => patch(g.id, (x) => ({ ...x, items: x.items.filter((y) => y.id !== it.id) }))}
            />
          ))}
          <AddButton
            label="Ajouter une dépense"
            onClick={() => patch(g.id, (x) => ({ ...x, items: [...x.items, { id: uid(), name: 'Nouveau', amount: 0 }] }))}
          />
        </Card>
      ))}
      <AddButton
        label="Ajouter une catégorie"
        onClick={() => setGroups([...groups, { id: uid(), name: 'Nouvelle catégorie', items: [] }])}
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
function SankeyNode({ x = 0, y = 0, width = 0, height = 0, payload, containerWidth = 0 }: NodeProps) {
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

function SankeyTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: { name?: string; value?: number; source?: { name: string }; target?: { name: string } } }> }) {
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
    v.replace(/var\((--[a-z0-9-]+)\)/gi, (_, name: string) => styles.getPropertyValue(name).trim() || '#000');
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
