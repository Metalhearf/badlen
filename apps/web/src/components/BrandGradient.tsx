import { useEffect, useRef, type CSSProperties } from 'react';
import {
  mountGradient,
  type GradientOptions,
  type GradientStyle,
} from '../../../../packages/brand/gradient';

/**
 * The brand gradient as a canvas filling its box. The canvas stays transparent where WebGL2
 * is missing, so the screen is as it was without it. Absolutely placed by the caller, behind
 * the text (`-z-10` inside an `isolate` parent), and masked off whatever must keep the plain
 * ground.
 */
export function BrandGradient({
  stops,
  variant,
  crest,
  radius,
  className,
  style,
  onDrawn,
}: Omit<GradientOptions, 'style'> & {
  /** The arc unless said otherwise. */
  variant?: GradientStyle;
  className?: string;
  style?: CSSProperties;
  /** Told once whether the gradient is drawn, for a layout that makes room for it only then. */
  onDrawn?: (drawn: boolean) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const gradient = mountGradient(canvas.current!, { stops, style: variant, crest, radius });
    onDrawn?.(gradient !== null);
    return () => gradient?.destroy();
  }, [stops, variant, crest, radius, onDrawn]);
  return <canvas ref={canvas} aria-hidden className={className} style={style} />;
}
