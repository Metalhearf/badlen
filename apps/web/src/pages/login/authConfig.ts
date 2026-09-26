import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';

interface AuthConfig {
  /** Whether public sign-up is open (self-host toggle); hides the register link if not. */
  registrationEnabled: boolean;
  /** Whether a read-only demo account is seeded; shows a one-click "try the demo" button. */
  demoAvailable: boolean;
}

/** Nothing has answered yet: the screen offers what an ordinary instance offers. */
const UNANSWERED: AuthConfig = { registrationEnabled: true, demoAvailable: false };

/**
 * With no answer the two flags hold their closed value rather than their open one: a
 * register form the instance refuses, or a demo button for an account nobody seeded,
 * both end on a refusal the reader can do nothing about. What `failed` adds is that the
 * screen can say so instead of quietly offering less than the instance does.
 */
const UNREACHABLE: AuthConfig = { registrationEnabled: false, demoAvailable: false };

/**
 * What the instance offers a visitor who is not signed in yet.
 *
 * Read through the app's query layer like everything else, so the sign-in screen gets the
 * cache, the retries and the failure handling the other twelve dozen reads already have.
 */
export function useAuthConfig() {
  const query = useQuery({
    queryKey: qk.authConfig(),
    queryFn: () => api.get<AuthConfig>('/auth/config'),
  });
  const config = query.isError ? UNREACHABLE : (query.data ?? UNANSWERED);
  return {
    ...config,
    failed: query.isError,
    retrying: query.isFetching,
    retry: () => void query.refetch(),
  };
}
