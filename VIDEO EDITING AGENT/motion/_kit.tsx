/** Shared by all animations: fonts, easing, sizes and safe areas. */
import React, { useEffect, useState } from 'react';
import { Easing, continueRender, delayRender, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { family, loadFonts } from '../../Backend/video-editing/graphics/src/fonts';
export { family };
export interface Base { width: number; height: number; fps: number; frames: number; /** Leave the background transparent. */ clear?: boolean }
const FONTS = ['Inter', 'Montserrat', 'Poppins', 'Space Grotesk', 'Oswald', 'Bebas Neue', 'Anton', 'Playfair Display', 'Cinzel', 'Dancing Script'];
/** Waits until every font is there, so that no frame shows a fallback. */
export const Ready: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [h] = useState(() => delayRender('fonts')), [ok, set] = useState(false);
  useEffect(() => { loadFonts(FONTS.flatMap((font) => [400, 700].map((weight) => ({ font, weight })))).finally(() => { set(true); continueRender(h); }); }, []);
  return ok ? <>{children}</> : null;
};
export const out = Easing.bezier(0.16, 1, 0.3, 1), inOut = Easing.bezier(0.76, 0, 0.24, 1), back = Easing.bezier(0.34, 1.56, 0.64, 1);
/** Time in seconds, a helper that moves a value between two moments, and `u`: one hundredth of the shorter side. */
export function useMotion() {
  const { fps, durationInFrames, width, height } = useVideoConfig(), t = useCurrentFrame() / fps, end = durationInFrames / fps;
  const go = (from: number, to: number, a: number, b: number, ease = out) => interpolate(t, [from, Math.max(from + 0.001, to)], [a, b], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease });
  return { t, end, go, width, height, u: Math.min(width, height) / 100, tall: height > width * 1.2 };
}
