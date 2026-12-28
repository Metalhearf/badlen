import { useTranslation } from 'react-i18next';
import type { TimelineItem } from '@badlen/shared';
import { timelineIcon } from '../icons';
import { MoneyText } from '../../lib/privacy';
import { itemDetail, itemLabel, whenText } from '../../lib/timeline';

/** What a point of the band or a marker of a chart says when it is hovered or focused. */
export function ItemSummary({ items }: { items: TimelineItem[] }) {
  const { t } = useTranslation('timeline');
  return (
    <span className="flex max-w-64 flex-col gap-1.5">
      {items.map((item) => {
        const Icon = timelineIcon(item.type);
        const detail = itemDetail(t, item);
        return (
          <span key={item.key} className="flex gap-2 text-xs">
            <Icon width={14} height={14} aria-hidden className="mt-0.5 shrink-0 text-ink-soft" />
            <span className="flex min-w-0 flex-col">
              <span className="font-medium text-ink">{itemLabel(t, item)}</span>
              <span className="text-ink-faint">{whenText(t, item)}</span>
              {detail && (
                <span className="text-ink-soft">
                  <MoneyText>{detail}</MoneyText>
                </span>
              )}
            </span>
          </span>
        );
      })}
    </span>
  );
}
