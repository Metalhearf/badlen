/**
 * The repository's star count, read once at build time and never in a reader's browser:
 * the page promises that nothing leaves the machine, and a request to GitHub from the
 * page would break that.
 *
 * Only the Cloudflare build (`WORKERS_CI=1`) asks. A local build, CI and a test run would
 * otherwise make the build depend on the network and on GitHub's unauthenticated rate
 * limit. Any failure gives `null`, because a missing figure must never fail a deploy.
 */
const REPO_API = 'https://api.github.com/repos/Metalhearf/badlen';
const TIMEOUT_MS = 5000;

let read: Promise<number | null> | undefined;

export const githubStars = (): Promise<number | null> => {
  read ??= (async () => {
    if (process.env.WORKERS_CI !== '1') return null;
    try {
      const res = await fetch(REPO_API, {
        headers: { accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) return null;
      const { stargazers_count } = (await res.json()) as { stargazers_count?: unknown };
      return typeof stargazers_count === 'number' && Number.isInteger(stargazers_count)
        ? stargazers_count
        : null;
    } catch {
      return null;
    }
  })();
  return read;
};

/** Below this the word reads better than a small number. */
export const STAR_THRESHOLD = 10;

/** `1.9K` in English, `1,9 k` in French, the plain number under a thousand. Truncated, never rounded up. */
export const compactStars = (stars: number, lang: 'en' | 'fr'): string => {
  if (stars < 1000) return String(stars);
  const k = stars / 1000;
  const whole = Math.floor(k);
  const tenth = Math.floor(k * 10) % 10;
  const digits =
    whole >= 10 || tenth === 0 ? String(whole) : `${whole}${lang === 'fr' ? ',' : '.'}${tenth}`;
  return lang === 'fr' ? `${digits} k` : `${digits}K`;
};
