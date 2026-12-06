import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { poolApi, type PoolSource } from '../src/features/pool/poolApi';
import { parseQuotaHistory } from '../src/features/pool/parseHistory';
import { loadPool } from '../src/features/pool/poolLoad';
import { apiClient } from '../src/services/api/client';
import type { QuotaHistory } from '../src/features/pool/types';
import { FIXTURE_NOW_MS, buildPoolFixture } from './fixtures/poolHistory';

const NOW = FIXTURE_NOW_MS;
const fresh = parseQuotaHistory(buildPoolFixture());
const stale: QuotaHistory = {
  ...fresh,
  samples: fresh.samples.filter((s) => s.atMs <= NOW - 30 * 60_000),
};

const fakeSource = (overrides: Partial<PoolSource> = {}) => {
  const calls: string[] = [];
  const source: PoolSource = {
    history: async () => {
      calls.push('history');
      return stale;
    },
    refresh: async () => {
      calls.push('refresh');
      return fresh;
    },
    ...overrides,
  };
  return { source, calls };
};
const httpError = (status: number, message = 'failed') =>
  Object.assign(new Error(message), { status });

describe('loading the pool', () => {
  test('on open, runs one recorder pass when the newest sample is older than the interval', async () => {
    const { source, calls } = fakeSource();
    const result = await loadPool(source, 'open', NOW);
    expect(calls).toEqual(['history', 'refresh']);
    expect(result).toEqual({ kind: 'ready', history: fresh });
  });

  test('on open, leaves a fresh history alone', async () => {
    const { source, calls } = fakeSource({ history: async () => fresh });
    await loadPool(source, 'open', NOW);
    expect(calls).toEqual([]);
  });

  test('polling only reads, even when the history is stale', async () => {
    const { source, calls } = fakeSource();
    const result = await loadPool(source, 'poll', NOW);
    expect(calls).toEqual(['history']);
    expect(result).toEqual({ kind: 'ready', history: stale });
  });

  test('a failed recorder pass on open still shows the recorded history', async () => {
    const { source } = fakeSource({
      refresh: async () => {
        throw httpError(500);
      },
    });
    expect(await loadPool(source, 'open', NOW)).toEqual({ kind: 'ready', history: stale });
  });

  test('the header refresh runs a pass and shows its result', async () => {
    const { source, calls } = fakeSource();
    expect(await loadPool(source, 'refresh', NOW)).toEqual({ kind: 'ready', history: fresh });
    expect(calls).toEqual(['refresh']);
  });

  test('reads only the window the chart draws', async () => {
    let since = 0;
    const { source } = fakeSource({
      history: async (sinceMs) => {
        since = sinceMs;
        return fresh;
      },
    });
    await loadPool(source, 'poll', NOW);
    expect(NOW - since).toBeGreaterThanOrEqual(3 * 24 * 3_600_000);
    expect(NOW - since).toBeLessThan(4 * 24 * 3_600_000);
  });

  test('a failure is an error state carrying the message', async () => {
    const { source } = fakeSource({
      history: async () => {
        throw httpError(502, 'bad gateway');
      },
    });
    expect(await loadPool(source, 'poll', NOW)).toEqual({ kind: 'failed', message: 'bad gateway' });
  });
});

describe('a hub without the quota history endpoint', () => {
  let server: ReturnType<typeof Bun.serve>;
  const paths: string[] = [];

  beforeAll(() => {
    server = Bun.serve({
      port: 0,
      fetch: (request) => {
        paths.push(`${request.method} ${new URL(request.url).pathname}`);
        return Response.json({ error: 'not found' }, { status: 404 });
      },
    });
    apiClient.setConfig({ apiBase: `http://127.0.0.1:${server.port}`, managementKey: '' });
  });
  afterAll(() => {
    server.stop(true);
    apiClient.setConfig({ apiBase: '', managementKey: '' });
  });

  test('404 becomes the unsupported state instead of a crash', async () => {
    expect(await loadPool(poolApi, 'open', NOW)).toEqual({ kind: 'unsupported' });
    expect(await loadPool(poolApi, 'refresh', NOW)).toEqual({ kind: 'unsupported' });
    expect(paths).toContain('GET /v8/management/quota/history');
    expect(paths).toContain('POST /v8/management/quota/history/refresh');
  });
});

describe('a hub that answers with something else', () => {
  let server: ReturnType<typeof Bun.serve>;

  beforeAll(() => {
    server = Bun.serve({ port: 0, fetch: () => Response.json({ hello: 'world' }) });
    apiClient.setConfig({ apiBase: `http://127.0.0.1:${server.port}`, managementKey: '' });
  });
  afterAll(() => {
    server.stop(true);
    apiClient.setConfig({ apiBase: '', managementKey: '' });
  });

  test('is an error state, not a crash', async () => {
    const result = await loadPool(poolApi, 'poll', NOW);
    expect(result.kind).toBe('failed');
  });
});
