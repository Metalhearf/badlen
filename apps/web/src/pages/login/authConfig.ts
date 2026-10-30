import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';

interface AuthConfig {
  /** Whether public sign-up is open (self-host toggle); hides the register link if not. */
  registrationEnabled: boolean;
}

/** Nothing has answered yet: the screen offers what an ordinary instance offers. */
const UNANSWERED: AuthConfig = { registrationEnabled: true };

/**
 * With no answer the flag is closed: a register form the instance refuses ends on a
 * refusal; `failed` lets the screen say so.
 */
const UNREACHABLE: AuthConfig = { registrationEnabled: false };

/** What the instance offers a visitor not signed in yet, through the query layer. */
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
