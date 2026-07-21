import { Card } from '../../components/ui';

export function AboutCard() {
  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">À propos</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-ink-faint">Application</dt>
        <dd className="font-medium">Badlen — gestionnaire de patrimoine</dd>
        <dt className="text-ink-faint">Version</dt>
        <dd className="tnum font-medium">{__APP_COMMIT__}</dd>
        <dt className="text-ink-faint">Licence</dt>
        <dd className="font-medium">AGPL-3.0</dd>
        <dt className="text-ink-faint">Code source</dt>
        <dd>
          <a
            href="https://github.com/Metalhearf/badlen"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-brand hover:underline"
          >
            github.com/Metalhearf/badlen
          </a>
        </dd>
      </dl>
    </Card>
  );
}
