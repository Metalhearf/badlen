import { Card } from '../components/ui';

export function PagePlaceholder({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex flex-col gap-6">
      <h2 className="font-display text-3xl tracking-tight">{title}</h2>
      <Card className="animate-rise">
        <div className="flex flex-col items-start gap-2 py-8">
          <span className="rounded-full bg-brand-soft px-2.5 py-1 text-xs font-medium text-brand">
            Bientôt
          </span>
          <p className="max-w-prose text-ink-soft">{description}</p>
        </div>
      </Card>
    </div>
  );
}
