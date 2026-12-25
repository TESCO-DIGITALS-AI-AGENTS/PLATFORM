import '@fontsource/inter/400.css'; import '@fontsource/inter/600.css'; import '@fontsource/inter/700.css'; import '@fontsource/inter/800.css';
import '@fontsource/montserrat/400.css'; import '@fontsource/montserrat/600.css'; import '@fontsource/montserrat/700.css'; import '@fontsource/montserrat/800.css';
import '@fontsource/poppins/400.css'; import '@fontsource/poppins/600.css'; import '@fontsource/poppins/700.css'; import '@fontsource/poppins/800.css';
import '@fontsource/space-grotesk/400.css'; import '@fontsource/space-grotesk/700.css';
import '@fontsource/oswald/400.css'; import '@fontsource/oswald/500.css'; import '@fontsource/oswald/700.css';
import '@fontsource/bebas-neue/400.css'; import '@fontsource/anton/400.css';
import '@fontsource/playfair-display/400.css'; import '@fontsource/playfair-display/500.css'; import '@fontsource/playfair-display/700.css';
import '@fontsource/cinzel/400.css'; import '@fontsource/cinzel/500.css'; import '@fontsource/cinzel/700.css';
import '@fontsource/dancing-script/400.css'; import '@fontsource/dancing-script/700.css';

const SINGLE = new Set(['Anton', 'Bebas Neue']);
/** Falls back to system fonts for scripts the bundled fonts do not cover, such as Tamil or Hindi. */
export const family = (f: string) => `"${f}", "Nirmala UI", "Noto Sans", "Segoe UI", system-ui, sans-serif`;
export const weightFor = (f: string, w: number) => (SINGLE.has(f) ? 400 : w);
export async function loadFonts(list: { font: string; weight: number }[]): Promise<void> {
  await Promise.all(list.map(({ font, weight }) => document.fonts.load(`${weightFor(font, weight)} 40px "${font}"`, 'Aa Éé 0123').catch(() => [])));
  await document.fonts.ready;
}
