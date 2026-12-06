/**
 * Raw body of GET /v8/management/quota/history, as the hub sends it (snake_case, RFC 3339).
 *
 * REAL: the account list and every value at `now` (weekly and session used_percent and resets_at).
 * SYNTHETIC: the four days of recorded history before `now`, built from the keyframes below so the
 * charts and burn rate have something to show. Nothing here comes from a real recorder.
 */
export const FIXTURE_NOW = '2026-12-06T15:10:00Z';
export const FIXTURE_NOW_MS = Date.parse(FIXTURE_NOW);

const HOUR = 3_600_000;
const INTERVAL_MS = 600_000;
const HISTORY_MS = 4 * 24 * HOUR;

type Keyframe = readonly [at: string, used: number];

interface WeeklyTrack {
  account: string;
  /** Used percent over time. Two keyframes at one instant make a reset. */
  keyframes: readonly Keyframe[];
  /** resets_at before each reset instant, then the final one. */
  resets: readonly string[];
}

interface SessionTrack {
  account: string;
  /** A session window ends at this instant and every 5h before and after it. */
  anchor: string;
  usedNow: number;
}

const WEEKLY: readonly WeeklyTrack[] = [
  {
    account: 'a1',
    keyframes: [
      ['2026-12-02T15:10:00Z', 35],
      ['2026-12-03T20:00:00Z', 52],
      ['2026-12-04T14:00:00Z', 71],
      ['2026-12-05T09:00:00Z', 90],
      ['2026-12-05T20:40:00Z', 100],
      [FIXTURE_NOW, 100],
    ],
    resets: ['2026-12-08T23:00:00Z'],
  },
  {
    account: 'a2',
    keyframes: [
      ['2026-12-02T15:10:00Z', 41],
      ['2026-12-04T00:00:00Z', 66],
      ['2026-12-05T22:59:59Z', 88],
      ['2026-12-05T23:00:00Z', 0],
      ['2026-12-06T06:00:00Z', 0.9],
      ['2026-12-06T12:10:00Z', 1.9],
      [FIXTURE_NOW, 2.4],
    ],
    resets: ['2026-12-05T23:00:00Z', '2026-12-12T23:00:00Z'],
  },
  {
    account: 'a3',
    keyframes: [
      ['2026-12-02T15:10:00Z', 58],
      ['2026-12-03T17:36:07Z', 91],
      ['2026-12-03T17:36:08Z', 0],
      ['2026-12-04T12:00:00Z', 3],
      ['2026-12-05T10:00:00Z', 8],
      ['2026-12-06T04:00:00Z', 10],
      [FIXTURE_NOW, 12],
    ],
    resets: ['2026-12-03T17:36:08Z', '2026-12-10T17:36:08Z'],
  },
];

const SESSIONS: readonly SessionTrack[] = [
  { account: 'a1', anchor: '2026-12-06T18:00:00Z', usedNow: 99.5 },
  { account: 'a2', anchor: '2026-12-06T20:00:00Z', usedNow: 18 },
];

const round1 = (value: number) => Math.round(value * 10) / 10;

const weeklyUsed = (track: WeeklyTrack, at: number): number => {
  const frames = track.keyframes.map(([time, used]) => ({ at: Date.parse(time), used }));
  let index = 0;
  frames.forEach((frame, i) => {
    if (frame.at <= at) index = i;
  });
  const from = frames[index];
  const to = frames[index + 1];
  if (!to || to.at === from.at) return from.used;
  return from.used + ((to.used - from.used) * (at - from.at)) / (to.at - from.at);
};

const weeklyResetsAt = (track: WeeklyTrack, at: number): string =>
  track.resets.find((reset) => Date.parse(reset) > at) ?? track.resets[track.resets.length - 1];

const sessionAt = (track: SessionTrack, at: number) => {
  const length = 5 * HOUR;
  const anchor = Date.parse(track.anchor);
  const end = anchor - Math.floor((anchor - at) / length) * length;
  const start = end - length;
  const nowStart = anchor - length;
  const used =
    end === anchor
      ? (track.usedNow * (at - start)) / (FIXTURE_NOW_MS - nowStart)
      : 30 + (((end / HOUR) * 37) % 70);
  const progress = end === anchor ? 1 : (at - start) / length;
  return {
    used: round1(Math.min(100, end === anchor ? used : used * progress)),
    resetsAt: new Date(end).toISOString().replace('.000Z', 'Z'),
  };
};

const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');

export const buildPoolFixture = () => {
  const samples: Array<Record<string, unknown>> = [];
  for (let at = FIXTURE_NOW_MS - HISTORY_MS; at <= FIXTURE_NOW_MS; at += INTERVAL_MS) {
    for (const track of WEEKLY) {
      samples.push({
        at: iso(at),
        account: track.account,
        window: 'weekly',
        used_percent: round1(weeklyUsed(track, at)),
        resets_at: weeklyResetsAt(track, at),
        window_seconds: 604800,
      });
    }
    for (const track of SESSIONS) {
      const { used, resetsAt } = sessionAt(track, at);
      samples.push({
        at: iso(at),
        account: track.account,
        window: 'session',
        used_percent: used,
        resets_at: resetsAt,
        window_seconds: 18000,
      });
    }
  }
  return {
    now: FIXTURE_NOW,
    interval_seconds: 600,
    accounts: [
      { id: 'a1', provider: 'claude', label: 'flowyourminds', disabled: false, last_error: null },
      { id: 'a2', provider: 'claude', label: 'secretz.main', disabled: false, last_error: null },
      { id: 'a3', provider: 'codex', label: 'flowyourminds', disabled: false, last_error: null },
    ],
    samples,
  };
};
