import { Component, type ReactNode } from 'react';
import i18n from '../i18n';
import { Button } from './ui';

interface Props {
  children: ReactNode;
  /**
   * Changes when the reader goes somewhere else. A caught error belongs to the page
   * that threw it, and leaving that page has to clear it: without this the card stayed
   * up for the rest of the session, so one failed chunk on /frais turned every later
   * click in the sidebar into the same "Une erreur est survenue", and the only way out
   * of the app was to reload it by hand.
   */
  resetKey: string;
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

  override componentDidUpdate(prev: Props) {
    if (this.state.hasError && prev.resetKey !== this.props.resetKey)
      this.setState({ hasError: false });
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
