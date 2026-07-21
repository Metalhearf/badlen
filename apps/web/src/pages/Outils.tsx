import { Navigate, useParams } from 'react-router-dom';
import { TOOLS } from '../components/tools/registry';

export function Outils() {
  const { slug } = useParams();
  const tool = TOOLS.find((t) => t.slug === slug);
  if (!tool) return <Navigate to={`/outils/${TOOLS[0]!.slug}`} replace />;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{tool.title}</h2>
        <p className="mt-1 text-sm text-ink-soft">{tool.desc}</p>
      </div>
      {tool.render()}
    </div>
  );
}
