/** The Dashi mark: a bowl of broth with three curls of steam. Stroke-only, so any colour works. */
export const DASHI_MARK_VIEWBOX = '0 0 64 64';
export const DASHI_MARK_PATH =
  'M8 31h48c0 13.5-10.7 23-24 23S8 44.5 8 31zM23 58h18M22 22c-4-4 4-8 0-13M32 22c-4-4 4-8 0-13M42 22c-4-4 4-8 0-13';
export const DASHI_MARK_STROKE_WIDTH = 4;

/** A favicon cannot inherit `currentColor`, so it follows the browser's colour scheme itself. */
export const DASHI_FAVICON_HREF = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${DASHI_MARK_VIEWBOX}">` +
    `<style>path{stroke:#1f2937}@media(prefers-color-scheme:dark){path{stroke:#e5e7eb}}</style>` +
    `<path d="${DASHI_MARK_PATH}" fill="none" stroke-width="${DASHI_MARK_STROKE_WIDTH}" ` +
    `stroke-linecap="round" stroke-linejoin="round"/></svg>`
)}`;
