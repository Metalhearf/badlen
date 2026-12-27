/**
 * The brand gradient: a light arc rising over the ground, its colours scattered by grain; or a
 * wavy ribbon with the same grain, or satin folds without it.
 * One WebGL2 fragment shader per canvas, in three steps: the shape gives each pixel a place
 * in a list of six colours, the surface (grain) nudges that place, then the place becomes a
 * colour by blending the two neighbouring stops in OKLab.
 *
 * The first and last stop are the page's own ground, so the arc fades into it without a
 * mask. The grain is a hash of the pixel's position, never of time: it sits still while the
 * light moves under it. Without WebGL2, `mountGradient` returns null and the caller leaves
 * the page as it was.
 */

/** Exactly six colours, `#rrggbb`, ground first and last. */
export type Stops = readonly [string, string, string, string, string, string];

export type GradientStyle = 'arc' | 'ribbon' | 'satin';

interface Shape {
  /** Where the arc's crest, or the ribbon's middle, sits, in canvas heights from the top. */
  crest: number;
  /** The arc's radius in canvas heights: larger is flatter. */
  radius: number;
}

export interface GradientOptions extends Partial<Shape> {
  /** The arc unless said otherwise. */
  style?: GradientStyle;
  /** The six stops for a theme; read again whenever `data-theme` or `data-skin` changes. */
  stops: (theme: 'dark' | 'light') => Stops;
}

export interface Gradient {
  /** Reads the stops again, for a change of colours the document did not announce. */
  refresh: () => void;
  /** Moves the arc, for a layout whose canvas changes shape. */
  setShape: (shape: Shape) => void;
  setStyle: (style: GradientStyle) => void;
  destroy: () => void;
}

// 30 fps is enough for light that drifts this slowly, and halves the cost of 60.
const FRAME_MS = 1000 / 30;
// Bounds the cost of one frame on a phone, where a full-screen canvas at 2x is 1.3 million
// pixels; the grain is 1.5 css pixels wide, so a slightly lower density is not visible.
const MAX_PIXELS = 1_000_000;
// A still frame is drawn at this moment of the drift, where the crest is well placed.
const STILL_SECONDS = 7;

const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
precision highp int;
out vec4 outColor;

uniform vec2 uSize;     // css pixels
uniform float uDpr;
uniform float uTime;    // seconds
uniform vec3 uLab[6];
uniform float uCrest;
uniform int uStyle;     // 0 arc, 1 ribbon, 2 satin
uniform float uRadius;

uint mixBits(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  return v.x ^ v.y;
}
float rand(vec2 cell) { return float(mixBits(uvec2(ivec2(cell) + 32768)) & 0xffffffu) / 16777215.0; }

float smoothNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(rand(i), rand(i + vec2(1, 0)), u.x), mix(rand(i + vec2(0, 1)), rand(i + 1.0), u.x), u.y);
}
float layered(vec2 p) {
  float sum = 0.0, amp = 0.55;
  for (int i = 0; i < 4; i++) { sum += amp * smoothNoise(p); p = p * 2.03 + vec2(5.2, 1.3); amp *= 0.45; }
  return sum / 0.99;
}

vec3 fromLab(vec3 c) {
  float l = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s = c.x - 0.0894841775 * c.y - 1.291485548 * c.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  vec3 lin = clamp(vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s), 0.0, 1.0);
  return mix(lin * 12.92, 1.055 * pow(lin, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, lin));
}

vec3 ramp(float t) {
  t = clamp(t, 0.0, 4.9999);
  int i = int(t);
  float f = fract(t);
  f = mix(f, f * f * (3.0 - 2.0 * f), 0.5);
  return fromLab(mix(uLab[i], uLab[i + 1], f));
}

// Across a ribbon: where s falls between the band's edges, as a place in the list. Unequal
// steps: a long soft rise from the ground, a thin bright middle, a long fall.
float across(float s) {
  float e[6] = float[6](-0.55, -0.22, -0.04, 0.06, 0.26, 0.70);
  for (int i = 0; i < 5; i++) {
    if (s < e[i + 1]) return float(i) + clamp((s - e[i]) / (e[i + 1] - e[i]), 0.0, 1.0);
  }
  return 5.0;
}

float wave(float x) {
  float T = uTime;
  return uCrest + 0.13 * sin(x * 2.7 - T * 0.30 + 0.9) + 0.045 * sin(x * 6.1 + T * 0.52 + 2.0);
}

// The shape: a place in the colour list, 0 to 5. Outside the arc a short bright rim and a
// long glow fall back to the ground (0); inside it the colours run on to the last stop.
float shape(vec2 px) {
  vec2 p = px / uSize.y;
  float T = uTime;
  if (uStyle == 1) {
    float h = 0.004;
    float slope = (wave(p.x + h) - wave(p.x - h)) / (2.0 * h);
    float width = 0.42 + 0.05 * sin(p.x * 2.1 + T * 0.22);
    return across((p.y - wave(p.x)) / width / sqrt(1.0 + slope * slope * 0.5));
  }
  if (uStyle == 2) {
    // Folds of one cloth, highlights thin, fading to the ground at the edges.
    float warp = layered(p * 0.9 + vec2(T * 0.02, 0.0));
    float f = p.y * 1.7 + 0.45 * sin(p.x * 1.3 + T * 0.2) + 1.1 * warp + 0.25 * sin(p.x * 3.1 - p.y * 2.0 + T * 0.15);
    float v = 0.5 + 0.5 * sin(f * 3.14159265 * 1.6);
    float fade = smoothstep(0.0, 0.3, p.y) * smoothstep(0.0, 0.3, 1.0 - p.y);
    return (0.1 + smoothstep(0.0, 1.0, v) + 2.0 * pow(v, 14.0)) * fade;
  }
  vec2 c = vec2(uSize.x / uSize.y * 0.62 + 0.04 * sin(T * 0.21), uCrest + uRadius);
  float d = length((p - c) * vec2(0.82, 1.0)) - uRadius - 0.015 * sin(T * 0.33);
  d += 0.006 * sin(atan(p.y - c.y, p.x - c.x) * 7.0 + T * 0.4);
  if (d > 0.0) return 3.0 * (0.55 * exp(-d / 0.035) + 0.45 * exp(-d / 0.22));
  return 3.0 + 2.0 * clamp(-d / 0.09, 0.0, 1.0);
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr;
  // Surface: each 1.5px speck picks a nearby place in the list, so colours scatter into each other.
  float t = shape(px);
  if (uStyle == 2) {
    outColor = vec4(ramp(t + (rand(floor(px)) - 0.5) * 0.02), 1.0);
    return;
  }
  vec2 g = floor(px / 1.5);
  float n = rand(g) + rand(g + 71.0) - 1.0;
  outColor = vec4(ramp(t + n * 0.30 * smoothstep(0.05, 0.9, min(t, 5.0 - t))), 1.0);
}`;

const channel = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

function oklab(hex: string): number[] {
  const [r, g, b] = [0, 1, 2].map((i) => linear(channel(hex, i))) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? 'shader failed to compile');
  }
  return shader;
}

const themeOf = (): 'dark' | 'light' =>
  document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';

/** Draws the gradient into `canvas`; null where WebGL2 or the shader is unavailable. */
export function mountGradient(
  canvas: HTMLCanvasElement,
  options: GradientOptions,
): Gradient | null {
  const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false });
  if (!gl) return null;
  let program: WebGLProgram;
  try {
    program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('link failed');
  } catch {
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  // One oversized triangle covers the canvas.
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'a');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const [size, dpr, time, lab, crest, radius, styleAt] = [
    'uSize',
    'uDpr',
    'uTime',
    'uLab',
    'uCrest',
    'uRadius',
    'uStyle',
  ].map(at);
  const STYLE_INDEX: Record<GradientStyle, number> = { arc: 0, ribbon: 1, satin: 2 };
  gl.uniform1i(styleAt!, STYLE_INDEX[options.style ?? 'arc']);
  gl.uniform1f(crest!, options.crest ?? 0.8);
  gl.uniform1f(radius!, options.radius ?? 1.42);

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const origin = performance.now() - STILL_SECONDS * 1000;
  let width = 1;
  let height = 1;
  let ratio = 1;
  let onScreen = true;
  let frame = 0;
  let lastDraw = 0;

  const paint = () => {
    gl.uniform2f(size!, width, height);
    gl.uniform1f(dpr!, ratio);
    gl.uniform1f(time!, reduced.matches ? STILL_SECONDS : (performance.now() - origin) / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const tick = (now: number) => {
    frame = 0;
    if (!onScreen || reduced.matches) return;
    if (now - lastDraw >= FRAME_MS) {
      lastDraw = now;
      paint();
    }
    frame = requestAnimationFrame(tick);
  };
  const run = () => {
    if (!frame && onScreen && !reduced.matches) frame = requestAnimationFrame(tick);
  };

  const readStops = () => {
    gl.uniform3fv(lab!, options.stops(themeOf()).flatMap(oklab));
    paint();
  };

  const resize = () => {
    const box = canvas.getBoundingClientRect();
    width = Math.max(1, box.width);
    height = Math.max(1, box.height);
    ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / (width * height)));
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    paint();
  };

  const resizeObserver = new ResizeObserver(resize);
  const visibility = new IntersectionObserver(([entry]) => {
    onScreen = entry!.isIntersecting;
    run();
  });
  const theme = new MutationObserver(readStops);
  const motion = () => {
    paint();
    run();
  };

  resizeObserver.observe(canvas);
  visibility.observe(canvas);
  theme.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-skin'],
  });
  reduced.addEventListener('change', motion);
  readStops();
  resize();
  run();

  return {
    refresh: readStops,
    setShape(next) {
      gl.uniform1f(crest!, next.crest);
      gl.uniform1f(radius!, next.radius);
      paint();
    },
    setStyle(next) {
      gl.uniform1i(styleAt!, STYLE_INDEX[next]);
      paint();
    },
    destroy() {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      visibility.disconnect();
      theme.disconnect();
      reduced.removeEventListener('change', motion);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

/** The site's night and day stops: blue and orange, the day fringe lightened to keep text over 4.5:1. */
export const BRAND_STOPS = (theme: 'dark' | 'light'): Stops =>
  theme === 'light'
    ? ['#e1e2e7', '#7aa2f7', '#2e7de9', '#ff9e64', '#b15c00', '#e1e2e7']
    : ['#1a1b26', '#7aa2f7', '#c0caf5', '#ff9e64', '#f7768e', '#1a1b26'];
