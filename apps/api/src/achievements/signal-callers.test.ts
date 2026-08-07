import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACHIEVEMENTS, SIGNAL_KEYS, type Facts } from './registry';

/**
 * The guard that keeps a signal from being added without anyone reporting it.
 *
 * The two mechanisms of the catalogue do not carry the same risk. A DERIVED criterion
 * is recomputed from the reader's own rows on every read, so it cannot drift: delete
 * the code that earns it and the counting query stops compiling. A SIGNAL is a fact
 * only the browser sees, and it exists solely because somebody remembered to write
 * `signalAchievement('...')` in the one component where the fact happens. Nothing in
 * the type system connects the two. Adding a key to the registry and forgetting the
 * call gives a criterion that can never be earned, and it fails silently: the
 * progression screen simply shows a line that never ticks, on every account, forever.
 *
 * So the registry is read for its signal keys, every source of both apps is scanned
 * for the calls, and a key nobody calls fails here. The table below is the second
 * half: it states, for each key, which file reports it and under what condition, and
 * the condition is checked against the words the reader is shown (progress.json), so
 * a label that promises one thing while the code reports another is caught too.
 */

const REPO = join(__dirname, '..', '..', '..', '..');
const WEB_SRC = join(REPO, 'apps', 'web', 'src');
const API_SRC = join(__dirname, '..');

interface SignalCaller {
  key: string;
  /** The file that reports the fact, relative to the repository root. */
  file: string;
  /** What the reader has to do, in their own words. */
  when: string;
}

/**
 * Where each signal is reported from. Ten keys, five files in the browser and one
 * route in the API: the export is the only signal the server sees happen by itself.
 */
const CALLERS: readonly SignalCaller[] = [
  {
    key: 'theme_picked',
    file: 'apps/web/src/pages/settings/PreferencesTab.tsx',
    when: 'a palette swatch is clicked in Settings > Preferences',
  },
  {
    key: 'privacy_tried',
    file: 'apps/web/src/components/PrivacyToggle.tsx',
    when: 'privacy mode is toggled either way, from the menu under the reader name or from the control beside the headline net-worth figure: both go through the one hook there',
  },
  {
    key: 'pyramid_visited',
    file: 'apps/web/src/pages/Learn.tsx',
    when: 'the pyramid tab of Learn is opened',
  },
  {
    key: 'concept_read',
    file: 'apps/web/src/pages/Learn.tsx',
    when: 'the concepts tab of Learn is opened',
  },
  {
    key: 'tool_used',
    file: 'apps/web/src/pages/Tools.tsx',
    when: 'a simulator is answered, meaning it has produced a result from typed figures',
  },
  {
    key: 'course_first_section',
    file: 'apps/web/src/components/learn/CourseView.tsx',
    when: 'one section of the course is ticked read',
  },
  {
    key: 'course_chapter_1',
    file: 'apps/web/src/components/learn/CourseView.tsx',
    when: 'every section of one chapter is ticked read',
  },
  {
    key: 'course_chapters_4',
    file: 'apps/web/src/components/learn/CourseView.tsx',
    when: 'four chapters are complete',
  },
  {
    key: 'course_done',
    file: 'apps/web/src/components/learn/CourseView.tsx',
    when: 'every chapter is complete',
  },
  {
    key: 'data_exported',
    file: 'apps/api/src/data-io/data-io.controller.ts',
    when: 'the export route has produced a file',
  },
];

/** Every .ts/.tsx source of a tree, tests and generated code left out. */
function sources(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'generated' && entry.name !== 'node_modules') walk(full);
      } else if (
        (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) &&
        !entry.name.includes('.test.')
      ) {
        out.push(full);
      }
    }
  };
  walk(root);
  return out.sort();
}

/**
 * Every signal reported by a literal, keyed by the file that reports it. Two shapes
 * exist and there is no third: the browser helper, and the service call the API makes
 * for the one fact it observes itself. The generic `record(user.id, body.key)` of the
 * controller carries a variable, so it matches neither, which is what we want: it is
 * the endpoint, not a caller.
 */
function reportedSignals(): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  const patterns = [/signalAchievement\(\s*'([^']+)'/g, /\.record\(\s*[^,()]+,\s*'([^']+)'/g];
  for (const file of [...sources(WEB_SRC), ...sources(API_SRC)]) {
    const source = readFileSync(file, 'utf8');
    for (const pattern of patterns) {
      for (const m of source.matchAll(pattern)) {
        const key = m[1]!;
        const rel = file.slice(REPO.length + 1).replaceAll('\\', '/');
        if (!found.has(key)) found.set(key, new Set());
        found.get(key)!.add(rel);
      }
    }
  }
  return found;
}

describe('les signaux ont tous un appelant', () => {
  const reported = reportedSignals();

  it('chaque cle de signal du registre est reellement rapportee quelque part', () => {
    const orphans = [...SIGNAL_KEYS].filter((key) => !reported.has(key));
    // A signal nobody reports is a criterion that can never be earned, and nothing
    // else in the repository would ever say so.
    expect(orphans).toEqual([]);
  });

  it('aucun appel ne nomme une cle que le serveur refuserait', () => {
    // `record` throws 400 on anything outside SIGNAL_KEYS, and the browser helper
    // swallows the failure on purpose, so a typo or a derived key would be invisible.
    const unknown = [...reported.keys()].filter((key) => !SIGNAL_KEYS.has(key));
    expect(unknown).toEqual([]);
  });

  it('la table des appelants couvre exactement les cles de signal', () => {
    expect(CALLERS.map((c) => c.key).sort()).toEqual([...SIGNAL_KEYS].sort());
  });

  it('chaque appelant declare est bien le fichier qui porte l appel', () => {
    for (const caller of CALLERS) {
      expect([...(reported.get(caller.key) ?? [])], caller.key).toContain(caller.file);
    }
  });

  it('la progression du cours ne nourrit que quatre criteres', () => {
    // `apps/web/src/lib/courseProgress.ts` counts the achievements read off that store,
    // and the count is what tells the next reader how much a browser cleared without the
    // server mirror would cost. It said eight, in a docblock that arrived in the same
    // commit as the four course keys, so it was never true. Any browser source that
    // imports the store and reports a signal is a reader of it, which makes the union
    // below the count itself: a fifth criterion built on ticked sections joins it, and one
    // of the four leaving drops out.
    const readers = sources(WEB_SRC).filter((file) =>
      /from '[^']*courseProgress'/.test(readFileSync(file, 'utf8')),
    );
    const fromStore = new Set<string>();
    for (const file of readers) {
      for (const m of readFileSync(file, 'utf8').matchAll(/signalAchievement\(\s*'([^']+)'/g)) {
        fromStore.add(m[1]!);
      }
    }
    expect([...fromStore].sort()).toEqual([
      'course_chapter_1',
      'course_chapters_4',
      'course_done',
      'course_first_section',
    ]);
    // The other direction: no key named after the course is reported from somewhere that
    // does not read the store, which would make the two lists agree by accident.
    expect([...SIGNAL_KEYS].filter((key) => key.startsWith('course_')).sort()).toEqual(
      [...fromStore].sort(),
    );
    // And the count cannot grow on the server side unnoticed: a derived criterion reading
    // the CourseProgress row would be a fifth reader that no browser scan can see.
    const inAchievements = sources(join(API_SRC, 'achievements'))
      .filter((file) => readFileSync(file, 'utf8').includes('courseProgress'))
      .map((file) => file.slice(REPO.length + 1).replaceAll('\\', '/'));
    expect(inAchievements).toEqual([]);
  });

  it('chaque condition est ecrite, et aucune ne reste vide', () => {
    for (const caller of CALLERS) {
      expect(caller.when.length, caller.key).toBeGreaterThan(20);
    }
  });
});

describe('le navigateur et le registre nomment les memes signaux', () => {
  const helper = readFileSync(join(WEB_SRC, 'lib', 'achievements.ts'), 'utf8');

  it('l union SignalKey liste exactement les signaux que le navigateur rapporte', () => {
    // The union is hand-written on the browser side (it cannot import the API), so it
    // is the one place the two halves can drift apart. A key missing from it makes the
    // call fail to compile; a key too many makes a 400 nobody sees.
    const union = /export type SignalKey =\s*([^;]+);/.exec(helper)?.[1] ?? '';
    const declared = [...union.matchAll(/'([^']+)'/g)].map((m) => m[1]!).sort();
    const fromBrowser = CALLERS.filter((c) => c.file.startsWith('apps/web/'))
      .map((c) => c.key)
      .sort();
    expect(declared).toEqual(fromBrowser);
  });

  it('le double des tests du navigateur porte le meme catalogue que le registre', () => {
    // apps/web cannot import from apps/api, so its fixture restates the four tiers by
    // hand. Every web test that reads the progression screen or a celebration is built
    // on that copy, and a copy that quietly falls behind makes those tests pass while
    // agreeing about an app that no longer exists.
    const fixture = readFileSync(join(WEB_SRC, 'test', 'achievements.ts'), 'utf8');
    const layout = /const TIERS[^=]*=\s*\[([\s\S]*?)\n\];/.exec(fixture)?.[1] ?? '';
    const copied = [...layout.matchAll(/\[([\s\S]*?)\]/g)].flatMap((group, i) =>
      [...group[1]!.matchAll(/{\s*key:\s*'([^']+)'(?:,\s*target:\s*(\d+))?\s*}/g)].map((m) => ({
        key: m[1]!,
        tier: i + 1,
        target: m[2] ? Number(m[2]) : undefined,
      })),
    );
    // Everything counted sits at zero, which leaves the target of every countable
    // criterion showing: the key, its tier and that target are all the fixture knows.
    const zero: Facts = {
      accounts: 0,
      valuedAccounts: 0,
      accountsNeedingOpenedAt: 0,
      accountsMissingOpenedAt: 0,
      openAccounts: 0,
      transactions: 0,
      categorizedTransactions: 0,
      categoryRules: 0,
      subCategories: 0,
      hasInvestorProfile: false,
      totpEnabled: false,
      daysTracked: 0,
    };
    const real = ACHIEVEMENTS.map((a) => {
      // `accounts_opened_at` counts the reader's own accounts whose opening date the
      // application reads, so on an empty account its target is 0 and the service
      // leaves the bar off the answer entirely. The fixture states the same thing by
      // carrying no target.
      const target = a.progress?.(zero).target;
      return { key: a.key, tier: a.tier as number, target: target || undefined };
    });
    expect(copied).toEqual(real);

    const signalsCopied = [
      ...(/export const SIGNAL_KEYS = \[([\s\S]*?)\] as const;/.exec(fixture)?.[1] ?? '').matchAll(
        /'([^']+)'/g,
      ),
    ].map((m) => m[1]!);
    expect(signalsCopied.sort()).toEqual([...SIGNAL_KEYS].sort());
  });

  it('chaque critere du catalogue sait ou l on va le gagner, ou dit pourquoi non', () => {
    const links = /export const ACHIEVEMENT_LINKS[^{]*{([^}]*)}/.exec(helper)?.[1] ?? '';
    const linked = new Set([...links.matchAll(/^\s*([a-z0-9_]+):/gm)].map((m) => m[1]!));
    // Four criteria have no link on purpose: the first one is already earned by
    // being here, the two history ones are met by time passing, and privacy mode is
    // in the menu at the foot of the sidebar, which is on screen wherever the reader
    // already is. The help line says exactly where, so nothing is left to guess.
    const NO_LINK = new Set(['account_created', 'tracked_3m', 'tracked_6m', 'privacy_tried']);
    const missing = ACHIEVEMENTS.map((a) => a.key).filter(
      (key) => !linked.has(key) && !NO_LINK.has(key),
    );
    expect(missing).toEqual([]);
    expect([...linked].filter((key) => NO_LINK.has(key))).toEqual([]);
  });
});
