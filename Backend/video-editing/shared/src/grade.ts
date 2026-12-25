import type { Grade } from './timeline';

/**
 * One colour pipeline for both the browser preview (SVG filter) and the final render (3D LUT):
 *   rgb -> 3x3 matrix (saturation + temperature + exposure) -> per-channel tone curve.
 */
interface Look { exposure: number; contrast: number; saturation: number; temperature: number; lift: number; shadows: [number, number, number]; highlights: [number, number, number]; vignette: number; grain: number }
const base: Look = { exposure: 0, contrast: 0, saturation: 0, temperature: 0, lift: 0, shadows: [0, 0, 0], highlights: [0, 0, 0], vignette: 0, grain: 0 };

export const LOOKS: Record<Grade['preset'], Look> = {
  none: base,
  cinematic: { ...base, exposure: -0.06, contrast: 0.28, saturation: -0.12, lift: 0.015, shadows: [-0.02, 0.005, 0.035], highlights: [0.03, 0.01, -0.03], vignette: 0.35, grain: 0.12 },
  teal_orange: { ...base, contrast: 0.25, saturation: 0.08, shadows: [-0.05, 0.015, 0.05], highlights: [0.06, 0.015, -0.06], vignette: 0.25 },
  luxury_gold: { ...base, exposure: -0.05, contrast: 0.3, saturation: -0.08, temperature: 0.18, shadows: [0.01, 0, -0.01], highlights: [0.045, 0.02, -0.04], vignette: 0.4 },
  fashion_matte: { ...base, exposure: 0.03, contrast: 0.1, saturation: -0.2, lift: 0.055, shadows: [0.01, 0, 0.02], highlights: [0.01, 0, 0.005], grain: 0.08 },
  street_contrast: { ...base, contrast: 0.45, saturation: -0.1, shadows: [-0.01, 0, 0.015], highlights: [0.01, 0.01, 0], vignette: 0.3, grain: 0.22 },
  clean_bright: { ...base, exposure: 0.1, contrast: 0.06, saturation: -0.04, lift: 0.01, highlights: [0.01, 0.01, 0.01] },
  documentary: { ...base, contrast: 0.12, saturation: -0.14, temperature: 0.04, lift: 0.01, grain: 0.06 },
  vibrant: { ...base, exposure: 0.04, contrast: 0.2, saturation: 0.3 },
  corporate_cool: { ...base, exposure: 0.05, contrast: 0.12, saturation: -0.05, temperature: -0.12 },
  golden_hour: { ...base, exposure: 0.03, contrast: 0.16, saturation: 0.14, temperature: 0.28, highlights: [0.03, 0.01, -0.02], vignette: 0.15 },
  neon_night: { ...base, contrast: 0.35, saturation: 0.35, temperature: -0.15, shadows: [0.03, -0.02, 0.06], highlights: [0.03, -0.01, 0.04], vignette: 0.35 },
  noir: { ...base, contrast: 0.45, saturation: -1, vignette: 0.45, grain: 0.25 },
};

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

export interface ResolvedGrade { identity: boolean; matrix: number[][]; curves: number[][]; vignette: number; grain: number }

export function resolveGrade(g: Grade): ResolvedGrade {
  const L = LOOKS[g.preset], k = g.intensity;
  const exposure = L.exposure * k + g.brightness * 0.6;
  const contrast = clamp(L.contrast * k + g.contrast, -0.9, 1.5);
  const sat = Math.max(0, 1 + L.saturation * k + g.saturation);
  const temp = L.temperature * k + g.temperature;
  const gain = 2 ** exposure;
  const wb = [1 + temp * 0.16, 1, 1 - temp * 0.2].map((v) => v * gain);
  const lum = [0.2126, 0.7152, 0.0722];
  const matrix = [0, 1, 2].map((r) => [0, 1, 2].map((c) => wb[r] * (lum[c] * (1 - sat) + (r === c ? sat : 0))));
  const N = 33;
  const curves = [0, 1, 2].map((ch) => Array.from({ length: N }, (_, i) => {
    const x = i / (N - 1);
    // S-curve around mid-grey for positive contrast, flattening for negative.
    const s = x * x * (3 - 2 * x);
    let y = contrast >= 0 ? x + (s - x) * Math.min(2, contrast * 1.6) : 0.5 + (x - 0.5) * (1 + contrast * 0.8);
    y += L.lift * k * (1 - x) + L.shadows[ch] * k * (1 - x) ** 2 + L.highlights[ch] * k * x * x;
    return clamp(y);
  }));
  const vignette = clamp(L.vignette * k + g.vignette), grain = clamp(L.grain * k + g.grain);
  const identity = Math.abs(exposure) + Math.abs(contrast) + Math.abs(sat - 1) + Math.abs(temp) < 1e-6 && g.preset === 'none';
  return { identity, matrix, curves, vignette, grain };
}

const curveAt = (c: number[], x: number) => {
  const p = clamp(x) * (c.length - 1), i = Math.min(c.length - 2, Math.floor(p));
  return c[i] + (c[i + 1] - c[i]) * (p - i);
};
export function applyGrade(r: ResolvedGrade, rgb: [number, number, number]): [number, number, number] {
  return [0, 1, 2].map((i) => curveAt(r.curves[i], r.matrix[i][0] * rgb[0] + r.matrix[i][1] * rgb[1] + r.matrix[i][2] * rgb[2])) as [number, number, number];
}
export function toCube(r: ResolvedGrade, n = 33): string {
  const lines = [`LUT_3D_SIZE ${n}`];
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let rr = 0; rr < n; rr++) {
    lines.push(applyGrade(r, [rr / (n - 1), g / (n - 1), b / (n - 1)]).map((v) => v.toFixed(5)).join(' '));
  }
  return lines.join('\n') + '\n';
}
