import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DASHI_FAVICON_HREF } from '../src/assets/dashiMark';
import { DashiMark } from '../src/components/ui/DashiMark';
import { PRODUCT_NAME } from '../src/utils/constants';

describe('Dashi branding', () => {
  test('the static page shows the product name and the same favicon the app installs', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toContain(`<title>${PRODUCT_NAME}</title>`);
    expect(html).toContain(`href="${DASHI_FAVICON_HREF}"`);
  });

  test('the mark takes its colour from the theme and is hidden unless labelled', () => {
    const decorative = renderToStaticMarkup(createElement(DashiMark));
    expect(decorative).toContain('stroke="currentColor"');
    expect(decorative).toContain('aria-hidden="true"');
    const labelled = renderToStaticMarkup(createElement(DashiMark, { label: PRODUCT_NAME }));
    expect(labelled).toContain('role="img"');
    expect(labelled).toContain(`aria-label="${PRODUCT_NAME}"`);
  });
});
