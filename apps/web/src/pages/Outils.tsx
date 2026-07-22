import { Navigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { TOOLS } from '../components/tools/registry';

export function Outils() {
  const { t } = useTranslation('tools');
  const { slug } = useParams();
  const tool = TOOLS.find((t) => t.slug === slug);
  if (!tool) return <Navigate to={`/outils/${TOOLS[0]!.slug}`} replace />;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t(tool.titleKey)}</h2>
        <p className="mt-1 text-sm text-ink-soft">{t(tool.descKey)}</p>
      </div>
      {tool.render()}
    </div>
  );
}
