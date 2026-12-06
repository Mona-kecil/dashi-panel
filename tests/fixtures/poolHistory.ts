/**
 * Raw body of GET /v8/management/quota/history, as the hub sends it (snake_case, RFC 3339).
 *
 * The accounts and every value at `now` are live readings. Earlier recorder passes repeat those
 * values, so the history is flat; tests that need movement build their own samples.
 */
export const FIXTURE_NOW = '2026-12-06T15:56:10Z';
export const FIXTURE_NOW_MS = Date.parse(FIXTURE_NOW);

const MINUTE = 60_000;
const INTERVAL_MS = 10 * MINUTE;
/** The newest recorder pass, six minutes before `now`. */
const NEWEST_PASS_MS = Date.parse('2026-12-06T15:50:00Z');
const PASSES = 12;

interface Reading {
  account: string;
  window: 'session' | 'weekly';
  used: number;
  resetsAt: string;
  windowSeconds: number;
}

const READINGS: readonly Reading[] = [
  {
    account: 'a1',
    window: 'session',
    used: 22,
    resetsAt: '2026-12-06T20:40:00Z',
    windowSeconds: 18000,
  },
  {
    account: 'a1',
    window: 'weekly',
    used: 2.9,
    resetsAt: '2026-12-08T23:00:00Z',
    windowSeconds: 604800,
  },
  {
    account: 'a2',
    window: 'session',
    used: 88.3,
    resetsAt: '2026-12-06T20:00:00Z',
    windowSeconds: 18000,
  },
  {
    account: 'a2',
    window: 'weekly',
    used: 11.7,
    resetsAt: '2026-12-12T23:00:00Z',
    windowSeconds: 604800,
  },
  {
    account: 'a3',
    window: 'weekly',
    used: 12,
    resetsAt: '2026-12-10T17:36:08Z',
    windowSeconds: 604800,
  },
];

const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');

export const buildPoolFixture = () => ({
  now: FIXTURE_NOW,
  interval_seconds: 600,
  accounts: [
    { id: 'a1', provider: 'claude', label: 'flowyourminds', disabled: false, last_error: null },
    { id: 'a2', provider: 'claude', label: 'secretz.main', disabled: false, last_error: null },
    { id: 'a3', provider: 'codex', label: 'flowyourminds', disabled: false, last_error: null },
  ],
  samples: Array.from(
    { length: PASSES },
    (_, i) => NEWEST_PASS_MS - (PASSES - 1 - i) * INTERVAL_MS
  ).flatMap((at) =>
    READINGS.map((r) => ({
      at: iso(at),
      account: r.account,
      window: r.window,
      used_percent: r.used,
      resets_at: r.resetsAt,
      window_seconds: r.windowSeconds,
    }))
  ),
});
