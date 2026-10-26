import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { TimelineItem } from '@badlen/shared';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import type { AccountRow } from '../../lib/accounts';
import { Button } from '../ui';
import { IconPlus } from '../icons';
import { EventDialog } from './EventDialog';

/** A new event's form, opened already holding what the reader pointed at. */
export function draftEvent(over: Partial<TimelineItem> & Pick<TimelineItem, 'type' | 'date'>) {
  return {
    key: '',
    category: 'other',
    precision: 'day',
    approximate: false,
    end: null,
    endPrecision: null,
    ongoing: false,
    name: null,
    note: null,
    age: null,
    source: 'stated',
    accountId: null,
    onCharts: true,
    hidden: false,
    ...over,
  } as TimelineItem;
}

/**
 * The way from a chart or a suggestion to the event form: a button, then the form with the
 * date (and whatever else is known) filled in. Saved, the timeline answers anew.
 */
export function AddMarkerHere({ draft, label }: { draft: TimelineItem; label: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const { data: accounts } = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountRow[]>('/accounts'),
    enabled: open,
  });
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <IconPlus width={14} height={14} />
        {label}
      </Button>
      {open && (
        <EventDialog
          event={draft}
          accounts={accounts ?? []}
          onClose={() => setOpen(false)}
          onSaved={(fresh) => {
            qc.setQueryData(qk.timeline(), fresh);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
