import { Component, type ReactNode } from 'react';
import i18n from '../i18n';
import { Button } from './ui';

interface Props {
  children: ReactNode;
}
interface State {
  hasError: boolean;
}

/**
 * Catches render/lazy-import errors under a route so a failed chunk load or a
 * thrown query no longer leaves a blank or stuck screen. Offers a reload, which
 * fetches fresh chunks (dev rebuild or new deploy) and re-runs the queries.
 */
export class RouteErrorBoundary extends Component<Props, State> {
  override state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  private reload = () => window.location.reload();

  override render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="grid min-h-[50vh] place-items-center">
        <div className="flex max-w-sm flex-col items-center gap-3 text-center">
          <p className="font-display text-xl tracking-tight">{i18n.t('common:error.title')}</p>
          <p className="text-sm text-ink-soft">{i18n.t('common:error.message')}</p>
          <Button onClick={this.reload} className="mt-1">
            {i18n.t('common:error.reload')}
          </Button>
        </div>
      </div>
    );
  }
}
