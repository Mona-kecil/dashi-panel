import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '../src/i18n/index';
import { PoolCard } from '../src/features/pool/PoolCard';
import { createScales, dayTicks } from '../src/features/pool/chartGeometry';
import { parseQuotaHistory } from '../src/features/pool/parseHistory';
import { buildPoolView, chartDomain, providerPools } from '../src/features/pool/poolModel';
import { FIXTURE_NOW_MS, buildPoolFixture } from './fixtures/poolHistory';

const history = parseQuotaHistory(buildPoolFixture());
const cards = providerPools(history).map((pool) => buildPoolView(pool, history.nowMs));

const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('provider card', () => {
  test('Claude card shows the pooled number, the three stats and the legend', async () => {
    await i18n.changeLanguage('en');
    const copy = text(renderToStaticMarkup(createElement(PoolCard, { view: cards[0] })));
    expect(copy).toContain('Claude');
    expect(copy).toContain('2 accounts');
    expect(copy).toContain('98%');
    expect(copy).toContain('of 200%');
    expect(copy).toMatch(/First empty flowyourminds now, back \w{3} \d\d:\d\d/);
    expect(copy).toMatch(/secretz\.main 82% of 5h left, resets \w{3} \d\d:\d\d/);
    expect(copy).toMatch(/Next reset \+100% \w{3} \d\d:\d\d/);
    expect(copy).toMatch(/Burn, last 3h 0\.2%\/h/);
    expect(copy).toContain('Recorded');
    expect(copy).toContain('Projected');
  });

  test('Codex card has no 5-hour line and a singular account count', async () => {
    await i18n.changeLanguage('en');
    const copy = text(renderToStaticMarkup(createElement(PoolCard, { view: cards[1] })));
    expect(copy).toContain('1 account ');
    expect(copy).toContain('88%');
    expect(copy).toContain('of 100%');
    expect(copy).not.toContain('of 5h');
  });

  test('burn rate reads "-" until 3h of history exists', async () => {
    await i18n.changeLanguage('en');
    const view = { ...cards[0], burnPerHour: null };
    const copy = text(renderToStaticMarkup(createElement(PoolCard, { view })));
    expect(copy).toMatch(/Burn, last 3h -/);
  });

  test('times use a 24h clock', async () => {
    await i18n.changeLanguage('en');
    const copy = text(renderToStaticMarkup(createElement(PoolCard, { view: cards[0] })));
    expect(copy).not.toMatch(/\b(AM|PM)\b/i);
  });
});

describe('chart axis', () => {
  const domain = chartDomain(FIXTURE_NOW_MS);

  test('has a day tick at every local midnight between 3 days back and 7 days ahead', () => {
    const ticks = dayTicks(domain);
    expect(ticks.length).toBeGreaterThanOrEqual(10);
    expect(ticks.length).toBeLessThanOrEqual(11);
    for (const tick of ticks) {
      const day = new Date(tick);
      expect([day.getHours(), day.getMinutes(), day.getSeconds()]).toEqual([0, 0, 0]);
      expect(tick).toBeGreaterThanOrEqual(domain.startMs);
      expect(tick).toBeLessThanOrEqual(domain.endMs);
    }
  });

  test('stays on local midnights across a daylight-saving change', () => {
    const before = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      const ticks = dayTicks({
        startMs: Date.parse('2027-03-12T12:00:00Z'),
        endMs: Date.parse('2027-03-17T12:00:00Z'),
      });
      expect(ticks.map((t) => new Date(t).getHours())).toEqual(ticks.map(() => 0));
      expect(ticks.map((t) => (t - ticks[0]) / 3_600_000)).toContain(47); // the short day
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });

  test('puts the past edge on the left, the future edge on the right and 0 on the floor', () => {
    const box = { left: 40, top: 20, width: 600, height: 200 };
    const scales = createScales(domain, 200, box);
    expect(scales.x(domain.startMs)).toBe(40);
    expect(scales.x(domain.endMs)).toBe(640);
    expect(scales.y(0)).toBe(220);
    expect(scales.y(200)).toBe(20);
    expect(scales.timeAt(scales.x(domain.nowMs))).toBeCloseTo(domain.nowMs, 0);
    // Now sits 3 of the 10 days in.
    expect(scales.x(domain.nowMs)).toBeCloseTo(40 + 0.3 * 600, 6);
  });
});
