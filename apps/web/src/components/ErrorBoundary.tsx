import { Component, type ReactNode } from 'react';
import i18n from '../i18n';
import { Button } from './ui';

interface Props {
  children: ReactNode;
  /**
   * Changes when the reader goes somewhere else. A caught error belongs to the page that
   * threw it, and leaving that page has to clear it, or one failed chunk turns every later
   * click in the sidebar into the same card with no way out but a reload.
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

  // Back online, the route tries its chunk again; offline, the card drops its reload.
  private retry = () => this.setState({ hasError: false });
  private redraw = () => this.state.hasError && this.forceUpdate();

  override componentDidMount() {
    window.addEventListener('online', this.retry);
    window.addEventListener('offline', this.redraw);
  }

  override componentWillUnmount() {
    window.removeEventListener('online', this.retry);
    window.removeEventListener('offline', this.redraw);
  }

  private reload = () => window.location.reload();

  override render() {
    if (!this.state.hasError) return this.props.children;
    // A route whose code has not been fetched yet cannot be fetched without a network,
    // which is the commonest way to land here, so the offline sentence every failed load
    // uses takes the generic one's place. No reload then: it would lose the whole app for
    // "server unreachable", and the route comes back by itself with the network.
    const offline = typeof navigator !== 'undefined' && !navigator.onLine;
    return (
      <div className="grid min-h-[50vh] place-items-center">
        <div className="flex max-w-sm flex-col items-center gap-3 text-center">
          <p className="font-display text-xl tracking-tight">{i18n.t('common:error.title')}</p>
          <p className="text-sm text-ink-soft">
            {i18n.t(offline ? 'common:loadError.offline' : 'common:error.message')}
          </p>
          {!offline && (
            <Button onClick={this.reload} className="mt-1">
              {i18n.t('common:error.reload')}
            </Button>
          )}
        </div>
      </div>
    );
  }
}
