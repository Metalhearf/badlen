import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';
import { achievementsFixture } from '../test/achievements';
import { DEFAULT_SKIN, SKINS } from '../theme/skins';
import { reloadModuleGraph } from '../test/modules';

/**
 * One proof per signal key: the surface named by the guard is really the one that
 * reports it, and it reports it on the action the label promises rather than on the
 * page being rendered.
 *
 * The guard next door (apps/api/src/achievements/signal-callers.test.ts) proves a
 * caller exists. It cannot prove the caller fires at the right moment, and that is
 * where the two drifts found on a fresh account were: opening the simulators hub
 * earned "use a simulator" before anything was typed into one, and privacy mode only
 * counted when it was switched on, so a reader who already had amounts masked could
 * not earn it at all.
 *
 * Each key gets its trigger and, where there is a neighbouring non-action that must
 * stay silent (arriving on the hub, opening the glossary tab), that too.
 */

installLocalStorage();
installMatchMedia();

// The course progress the API holds for this reader. Empty by default, since most of
// these tests complete their lessons here in the browser; a test that fills it is asking
// what a browser holding nothing of its own does with progress that outlived it.
let storedCourse: {
  read: Record<string, number[]>;
  quiz: Record<string, unknown>;
  lessons: { done: string[] } | null;
} = { read: {}, quiz: {}, lessons: null };
// The account under test has done nothing yet: exactly the payload a fresh reader's
// first `/achievements` read returns.
const { get, post, del } = await import('../test/doubles/api');

beforeEach(() => {
  get.mockImplementation((path: string) => {
    if (path.startsWith('/achievements')) return Promise.resolve(achievementsFixture([]));
    if (path === '/course/progress') return Promise.resolve(storedCourse);
    return Promise.resolve({});
  });
  post.mockImplementation((_path: string, _body?: unknown) => Promise.resolve({ ok: true }));
  del.mockImplementation((_path: string) => Promise.resolve({}));
});

const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: { id: 'u1', username: 'lecteur', isDemo: false }, logout: () => {} }));
/** Keys the surface under test has reported since the last reset. */
const signalled = (): string[] =>
  post.mock.calls
    .filter(([path]) => path === '/achievements/signal')
    .map(([, body]) => (body as { key: string }).key);

/**
 * `signalAchievement` remembers what it has already sent for the life of the module,
 * on purpose: the server keeps the first date and repeating it would be noise. Every
 * test therefore starts from a fresh copy of the module, which is what a fresh page
 * load gives a fresh account. The providers are reloaded with them: a context read
 * from the old registry is a different object, and the component would not find it.
 */
async function freshModules() {
  await reloadModuleGraph();
  post.mockClear();
  return {
    Tools: (await import('../pages/Tools')).Tools,
    Learn: (await import('../pages/Learn')).Learn,
    AppLayout: (await import('../components/AppLayout')).AppLayout,
    PreferencesCard: (await import('../pages/settings/PreferencesTab')).PreferencesCard,
    CourseIndex: (await import('../components/learn/CourseView')).CourseIndex,
    LessonView: (await import('../components/learn/LessonView')).LessonView,
    course: await import('./courseProgress'),
    ThemeProvider: (await import('../theme/ThemeProvider')).ThemeProvider,
    PrivacyProvider: (await import('./privacy')).PrivacyProvider,
    queryClient: (await import('./queryClient')).queryClient,
  };
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

beforeEach(() => {
  post.mockClear();
  localStorage.clear();
  storedCourse = { read: {}, quiz: {}, lessons: null };
});

afterEach(() => {
  cleanup();
});

describe('theme_picked: choosing a palette', () => {
  it('is reported on the choice in the list, and not on merely drawing it', async () => {
    const { PreferencesCard, ThemeProvider } = await freshModules();
    render(
      <ThemeProvider>
        <PreferencesCard windowLabels={{} as never} />
      </ThemeProvider>,
    );
    expect(signalled()).toEqual([]);

    const other = SKINS.find((s) => s.id !== DEFAULT_SKIN)!;
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Palette'), { target: { value: other.id } });
    });
    expect(signalled()).toEqual(['theme_picked']);
  });
});

type Mods = Awaited<ReturnType<typeof freshModules>>;

describe('privacy_tried: trying privacy mode', () => {
  const mountLayout = ({ AppLayout, ThemeProvider, PrivacyProvider, queryClient }: Mods) =>
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/']}>
          <ThemeProvider>
            <PrivacyProvider>
              <Routes>
                <Route path="/" element={<AppLayout />} />
              </Routes>
            </PrivacyProvider>
          </ThemeProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

  /** Opens the menu under the reader's name, where the toggle lives. */
  const openMenu = async () => {
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /lecteur/i })[0]!);
    });
  };

  it('is reported when the amounts are masked', async () => {
    const mods = await freshModules();
    await act(async () => void mountLayout(mods));
    expect(signalled()).toEqual([]);

    await openMenu();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Masquer les montants' }));
    });
    expect(signalled()).toEqual(['privacy_tried']);
  });

  // The setting follows the account, so someone who masked their amounts before this
  // criterion existed arrives with it already on. Counting only the switching-on leaves
  // them owing a step they have plainly taken.
  it('is reported as well when the amounts were already masked', async () => {
    localStorage.setItem('badlen:pref:hideAmounts', 'true');
    const mods = await freshModules();
    await act(async () => void mountLayout(mods));

    await openMenu();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Afficher les montants' }));
    });
    expect(signalled()).toEqual(['privacy_tried']);
  });
});

describe('pyramid_visited and concept_read: the two tabs of the Learn page', () => {
  const mountLearn = (Learn: () => React.ReactElement, path: string) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/apprendre/*" element={<Learn />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

  it('has the pyramid report pyramid_visited and nothing else', async () => {
    const { Learn } = await freshModules();
    await act(async () => void mountLearn(Learn, '/apprendre/pyramide'));
    expect(signalled()).toEqual(['pyramid_visited']);
  });

  it('has the concept cards report concept_read and nothing else', async () => {
    const { Learn } = await freshModules();
    await act(async () => void mountLearn(Learn, '/apprendre/concepts'));
    expect(signalled()).toEqual(['concept_read']);
  });

  /**
   * The course index is the third thing this page renders, and it is the one no criterion
   * names: reading a chapter is what counts, opening the list of them is not. It is also
   * where an unknown `/apprendre/*` segment lands, `/apprendre/glossaire` included now
   * that the tab is gone and its address is a redirect the router resolves above this.
   */
  it('has the course index report nothing: no criterion names it', async () => {
    const { Learn } = await freshModules();
    await act(async () => void mountLearn(Learn, '/apprendre'));
    expect(signalled()).toEqual([]);
  });
});

describe('tool_used: using a simulator', () => {
  /**
   * The panel is `lazy`, so rendering it starts an `import()` and suspends. That import
   * pulls in recharts, and it was reaching it for the first time from inside a
   * `waitFor`: measured at 926 ms on a loaded machine, against the 1000 ms `waitFor`
   * spends by default before giving up. The test then failed on a stopwatch rather than
   * on the behaviour it names, and only when the machine was busy, which is the one
   * moment a suite has to be believed.
   *
   * Settling that import here, after the reset and before anything is timed, leaves
   * `lazy` a module already in the registry: it resolves on a microtask, the `act`
   * around the render flushes it, and the fields are on screen for the first assertion.
   * Nothing waits, so there is no clock left to lose against.
   *
   * The path is the simulator behind the `/outils/regle-72` entry mounted below; move
   * that slug to another calculator and this line moves with it.
   */
  const freshTools = async () => {
    const mods = await freshModules();
    await import('../components/tools/RuleOf72');
    return mods;
  };

  const mountTools = (Tools: () => React.ReactElement) =>
    render(
      <MemoryRouter initialEntries={['/outils/regle-72']}>
        <Routes>
          <Route path="/outils/:slug" element={<Tools />} />
        </Routes>
      </MemoryRouter>,
    );

  // The nudge on the progression screen links to /outils, which redirects to the
  // first calculator. Reporting on render meant the criterion was earned by clicking
  // the very link that says this is where to go and earn it.
  it('is not reported by landing on the simulator', async () => {
    const { Tools } = await freshTools();
    await act(async () => void mountTools(Tools));
    expect(screen.getAllByRole('textbox').length).toBeGreaterThan(0);
    expect(signalled()).toEqual([]);
  });

  it('is reported as soon as a figure of the simulator is changed', async () => {
    const { Tools } = await freshTools();
    await act(async () => void mountTools(Tools));
    expect(screen.getAllByRole('textbox').length).toBeGreaterThan(0);

    await act(async () => {
      fireEvent.change(screen.getAllByRole('textbox')[0]!, { target: { value: '9' } });
    });
    expect(signalled()).toEqual(['tool_used']);
  });

  // The steppers beside each field are buttons: they change the figure without ever
  // firing a change event on the input.
  it('is reported by the arrows beside the field as well', async () => {
    const { Tools } = await freshTools();
    await act(async () => void mountTools(Tools));
    const steppers = screen.getAllByRole('button');
    await act(async () => {
      fireEvent.click(steppers[steppers.length - 1]!);
    });
    expect(signalled()).toEqual(['tool_used']);
  });
});

describe('the four criteria of the course', () => {
  const mountCourse = (CourseIndex: () => React.ReactElement) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <CourseIndex />
        </MemoryRouter>
      </QueryClientProvider>,
    );

  /** The chapter slugs and lesson ids the `course` bundle really carries. */
  const chapters = () => {
    const list = i18n.t('chapters', { ns: 'course', returnObjects: true }) as {
      slug: string;
      lessons: { id: string }[];
    }[];
    return list.map((c) => ({ slug: c.slug, lessons: c.lessons.map((l) => l.id) }));
  };

  it('has one lesson done report course_first_section, and it alone', async () => {
    const { CourseIndex, course } = await freshModules();
    const [first] = chapters();
    act(() => course.completeLesson(first!.lessons[0]!));
    await act(async () => void mountCourse(CourseIndex));
    expect(signalled()).toEqual(['course_first_section']);
  });

  it('has a whole chapter report course_chapter_1 as well', async () => {
    const { CourseIndex, course } = await freshModules();
    const [first] = chapters();
    act(() => first!.lessons.forEach(course.completeLesson));
    await act(async () => void mountCourse(CourseIndex));
    expect(signalled().sort()).toEqual(['course_chapter_1', 'course_first_section']);
  });

  it('has four chapters report course_chapters_4 and eight report course_done', async () => {
    const { CourseIndex, course } = await freshModules();
    const all = chapters();
    expect(all.length).toBeGreaterThanOrEqual(4);
    act(() => {
      for (const c of all.slice(0, 4)) c.lessons.forEach(course.completeLesson);
    });
    await act(async () => void mountCourse(CourseIndex));
    expect(signalled()).toContain('course_chapters_4');
    expect(signalled()).not.toContain('course_done');

    cleanup();
    act(() => {
      for (const c of all) c.lessons.forEach(course.completeLesson);
    });
    await act(async () => void mountCourse(CourseIndex));
    expect(signalled()).toContain('course_done');
  });

  /**
   * The state a browser is in after `DELETE /achievements`: the unlocks are gone, the
   * course progress is not, because nothing deletes the two together. The four criteria
   * therefore come back by themselves on the next visit, which is why the reset docblock
   * in apps/api/src/achievements/achievements.service.ts keeps them out of what it says
   * goes to zero for good.
   */
  it("reports all four from the server's progress, with no lesson to go through again", async () => {
    const all = chapters();
    storedCourse = { read: {}, quiz: {}, lessons: { done: all.flatMap((c) => c.lessons) } };
    const { CourseIndex } = await freshModules();
    // This browser went through nothing: it all comes from the row left on the server.
    expect(localStorage.getItem('badlen:course:lessons')).toBeNull();

    await act(async () => void mountCourse(CourseIndex));
    expect(signalled().sort()).toEqual([
      'course_chapter_1',
      'course_chapters_4',
      'course_done',
      'course_first_section',
    ]);
  });

  /** A reader who finished the course before it had lessons keeps all four. */
  it('reports all four from progress stored by section', async () => {
    storedCourse = {
      read: Object.fromEntries(chapters().map((c) => [c.slug, [0, 1, 2, 3, 4, 5]])),
      quiz: {},
      lessons: null,
    };
    const { CourseIndex } = await freshModules();
    await act(async () => void mountCourse(CourseIndex));
    expect(signalled().sort()).toEqual([
      'course_chapter_1',
      'course_chapters_4',
      'course_done',
      'course_first_section',
    ]);
  });

  /** Which keys were recorded as already seen: what was there before, not a gesture. */
  const quiet = (): string[] =>
    post.mock.calls
      .filter(([path]) => path === '/achievements/seen')
      .flatMap(([, body]) => (body as { keys: string[] }).keys);

  it('records progress that was already there without announcing it', async () => {
    storedCourse = { read: {}, quiz: {}, lessons: { done: chapters()[0]!.lessons } };
    const { CourseIndex } = await freshModules();
    await act(async () => void mountCourse(CourseIndex));
    expect(quiet().sort()).toEqual(['course_chapter_1', 'course_first_section']);
  });

  it('announces the chapter its last lesson finishes, at the button', async () => {
    const { LessonView, course } = await freshModules();
    const [first] = chapters();
    const last = first!.lessons.at(-1)!;
    act(() => first!.lessons.slice(0, -1).forEach(course.completeLesson));
    await act(
      async () =>
        void render(
          <QueryClientProvider client={new QueryClient()}>
            <MemoryRouter initialEntries={[`/apprendre/cours/${first!.slug}/${last}`]}>
              <Routes>
                <Route path="/apprendre/cours/:slug/:lesson" element={<LessonView />} />
                <Route path="*" element={null} />
              </Routes>
            </MemoryRouter>
          </QueryClientProvider>,
        ),
    );
    expect(signalled()).toEqual(['course_first_section']);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Terminer le chapitre' }));
    });
    expect(signalled()).toEqual(['course_first_section', 'course_chapter_1']);
    expect(quiet()).toEqual(['course_first_section']);
  });

  it('has a half-read chapter report no finished chapter', async () => {
    const { CourseIndex, course } = await freshModules();
    const [first] = chapters();
    act(() => first!.lessons.slice(1).forEach(course.completeLesson));
    await act(async () => void mountCourse(CourseIndex));
    expect(signalled()).toEqual(['course_first_section']);
  });
});
