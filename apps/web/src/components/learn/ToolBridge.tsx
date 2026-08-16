import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { IconArrowUpRight } from '../icons';
import { bridgeTools, type Bridge } from './bridges';

/**
 * The rendered half of a bridge: a quiet row of links to the simulators that
 * match a passage. It renders nothing unless the passage declares one, so most
 * of the course carries no call to action at all, and it stays a footnote under
 * the text rather than a banner: a reader who does not care reads past it, a
 * reader who does lands in the tool in one click.
 */
export function ToolBridge({ bridge, className }: { bridge?: Bridge; className?: string }) {
  const { t } = useTranslation(['learn', 'tools']);
  const tools = bridgeTools(bridge);
  if (!tools.length) return null;

  return (
    <div
      className={clsx(
        'flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-3.5',
        className,
      )}
    >
      <span className="font-mono text-xs tracking-wide text-ink-faint uppercase">
        {t('learn:bridge.label')}
      </span>
      {tools.map((tool) => {
        const Icon = tool.icon;
        const label = t(`tools:${tool.labelKey}`);
        return (
          <Link
            key={tool.slug}
            to={`/outils/${tool.slug}`}
            // The visible text is the tool name alone, so the prefix is repeated
            // here: out of context, "Compound interest" does not say it is a link
            // to a tool.
            aria-label={t('learn:bridge.openTool', { tool: label })}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-line px-2.5 py-1 text-xs font-medium text-ink-soft transition-colors hover:border-line-strong hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-11"
          >
            <Icon width={14} height={14} />
            {label}
            <IconArrowUpRight width={12} height={12} className="text-ink-faint" />
          </Link>
        );
      })}
    </div>
  );
}
