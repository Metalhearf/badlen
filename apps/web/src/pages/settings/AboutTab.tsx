import { useTranslation } from 'react-i18next';
import { Button, Card } from '../../components/ui';
import { IconGitFork, IconSparkles } from '../../components/icons';
import { APP_VERSION } from '../../lib/version';
import { useWhatsNew } from '../../lib/whatsNew';

export function AboutCard() {
  const { t } = useTranslation(['settings', 'common']);
  const whatsNew = useWhatsNew();
  return (
    <Card className="animate-rise">
      <img src="/brand-mark.svg" alt="Badlen" className="mx-auto mb-4 h-24 w-24" />
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('about.title')}</h2>
      {/* `minmax(0, 1fr)` rather than `1fr`: a `1fr` track never shrinks below the
          min-content of what it holds, and the repository address in the last row is one
          unbreakable word, which carries every value in the column off a narrow page. */}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm">
        <dt className="text-ink-faint">{t('about.application')}</dt>
        {/* Composed from the tagline the shell already shows under the product name,
            rather than written out a second time: two descriptions of one thing drift. */}
        <dd className="font-medium">
          {t('about.applicationValue', { tagline: t('app.tagline', { ns: 'common' }) })}
        </dd>
        <dt className="self-baseline text-ink-faint">{t('about.version')}</dt>
        {/* The committed VERSION file, compiled in at build time, and the same figure the
            API serves at GET /version. Not the git commit, which a self-hosted image is
            built without a history to ask for. See apps/web/src/lib/version.ts. */}
        <dd className="flex flex-wrap items-center gap-x-3 gap-y-2 self-baseline">
          <span className="tnum font-medium">{APP_VERSION}</span>
          <Button variant="outline" size="sm" onClick={whatsNew.open}>
            <IconSparkles aria-hidden width={14} height={14} />
            {t('about.whatsNewOpen')}
          </Button>
        </dd>
        <dt className="text-ink-faint">{t('about.license')}</dt>
        <dd className="font-medium">AGPL-3.0</dd>
        <dt className="text-ink-faint">{t('about.source')}</dt>
        <dd>
          {/* The icon is decorative: the link already reads out its own address, and
              a fork announced beside it would only be noise. Through icons.tsx like
              every other one, so it carries the same 1.6 stroke. */}
          <a
            href="https://github.com/Metalhearf/badlen"
            target="_blank"
            rel="noreferrer"
            className="inline-flex max-w-full items-center gap-1.5 font-medium text-brand hover:underline pointer-coarse:min-h-9"
          >
            <IconGitFork aria-hidden className="shrink-0" width={14} height={14} />
            {/* An address has no spaces to break at, so it needs permission to break
                anywhere. In its own element, too: bare text in a flex row is an
                anonymous item, and there is no way to style one. */}
            <span className="min-w-0 wrap-anywhere">github.com/Metalhearf/badlen</span>
          </a>
        </dd>
      </dl>

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
          {t('about.nameTitle')}
        </h3>
        <p className="mt-2 text-xs leading-relaxed text-ink-soft">{t('about.nameStory')}</p>
      </div>

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
          {t('about.disclaimerTitle')}
        </h3>
        <p className="mt-2 text-xs leading-relaxed text-ink-soft">{t('about.disclaimer')}</p>
      </div>
    </Card>
  );
}
