import { useTranslation } from 'react-i18next';
import type { TimelineItem } from '@badlen/shared';
import { timelineIcon } from '../icons';
import { MoneyText } from '../../lib/privacy';
import { itemDetail, itemLabel, sourceText, whenText } from '../../lib/timeline';

/** What a point of the frise or a marker of a chart says when it is hovered or focused. */
export function ItemSummary({ items }: { items: TimelineItem[] }) {
  const { t } = useTranslation('timeline');
  return (
    <span className="flex flex-col gap-2">
      {items.map((item) => {
        const Icon = timelineIcon(item.type);
        const detail = itemDetail(t, item);
        return (
          <span key={item.key} className="flex gap-2 text-xs">
            <Icon width={14} height={14} aria-hidden className="mt-0.5 shrink-0 text-ink-soft" />
            <span className="flex min-w-0 flex-col">
              <span className="font-medium text-ink">{itemLabel(t, item)}</span>
              <span className="text-ink-soft">{whenText(t, item)}</span>
              {detail && (
                <span className="text-ink-soft">
                  <MoneyText>{detail}</MoneyText>
                </span>
              )}
              <span className="text-ink-faint">{sourceText(t, item)}</span>
            </span>
          </span>
        );
      })}
    </span>
  );
}
