import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { apiClient } from '../src/services/api/client';
import { obfuscatedStorage } from '../src/services/storage/secureStorage';
import { useAuthStore } from '../src/stores/useAuthStore';
import { useConfigStore } from '../src/stores/useConfigStore';
import { STORAGE_KEY_AUTH } from '../src/utils/constants';

/** A hub that trusts the local network (no key needed) or demands the key `hub-key`. */
let trusted = true;
let requests: Array<string | null> = [];
let server: ReturnType<typeof Bun.serve>;

const hub = (request: Request) => {
  const authorization = request.headers.get('authorization');
  requests.push(authorization);
  const allowed = authorization === 'Bearer hub-key' || (trusted && authorization === null);
  return allowed
    ? Response.json({ 'config-version': 8 })
    : Response.json({ error: 'missing management key' }, { status: 401 });
};

beforeAll(() => {
  server = Bun.serve({ port: 0, fetch: hub });
});
afterAll(() => server.stop(true));

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let values: Map<string, string>;

beforeEach(() => {
  values = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
  // The page is served by the hub, so the default API base is the hub's own origin. The app
  // logs out on every `unauthorized` event, so the shim does the same.
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      location: { protocol: 'http:', hostname: '127.0.0.1', port: String(server.port) },
      dispatchEvent: (event: Event) => {
        if (event.type === 'unauthorized') useAuthStore.getState().logout();
        return true;
      },
    },
  });
  trusted = true;
  requests = [];
  // A new page load: nothing probed yet, nothing saved.
  useAuthStore.getState().logout();
  useAuthStore.setState({ keylessProbeSpent: false, rememberPassword: false });
  useConfigStore.getState().clearCache();
  values.clear();
});

afterEach(() => {
  apiClient.setConfig({ apiBase: '', managementKey: '' });
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else Reflect.deleteProperty(globalThis, 'window');
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

const auth = () => useAuthStore.getState();

describe('keyless auto-connect on a trusted network', () => {
  test('connects without a key and without showing the login form', async () => {
    expect(auth().willProbeKeyless()).toBe(true);

    expect(await auth().restoreSession()).toBe(true);

    expect(requests).toEqual([null]);
    expect(auth().isAuthenticated).toBe(true);
    expect(auth().sessionKind).toBe('keyless');
    expect(auth().managementKey).toBe('');
    expect(auth().connectionStatus).toBe('connected');
  });

  test('later management requests stay keyless', async () => {
    await auth().restoreSession();
    await apiClient.get('/config');
    expect(requests).toEqual([null, null]);
  });

  test('is never remembered as a saved login', async () => {
    await auth().restoreSession();

    expect(values.has('isLoggedIn')).toBe(false);
    const saved = obfuscatedStorage.getItem<{ state: { managementKey?: string } }>(
      STORAGE_KEY_AUTH
    );
    expect(saved?.state.managementKey || '').toBe('');
    expect(auth().hasRestorableSession()).toBe(false);
  });

  test('checkAuth accepts a keyless session', async () => {
    await auth().restoreSession();
    useConfigStore.getState().clearCache();
    expect(await auth().checkAuth()).toBe(true);
    expect(requests).toEqual([null, null]);
  });
});

describe('an untrusted client', () => {
  beforeEach(() => {
    trusted = false;
  });

  test('gets the normal login form after a refused probe', async () => {
    expect(await auth().restoreSession()).toBe(false);

    expect(auth().isAuthenticated).toBe(false);
    expect(auth().sessionKind).toBeNull();
    expect(auth().willProbeKeyless()).toBe(false);
  });

  test('probes once per page load', async () => {
    await auth().restoreSession();
    await auth().restoreSession();
    expect(requests).toEqual([null]);
  });

  test('still logs in with a key afterwards', async () => {
    await auth().restoreSession();
    await auth().login({
      apiBase: auth().apiBase || `http://127.0.0.1:${server.port}`,
      managementKey: 'hub-key',
    });
    expect(auth().sessionKind).toBe('key');
    expect(auth().managementKey).toBe('hub-key');
    expect(requests.at(-1)).toBe('Bearer hub-key');
  });

  test('a network failure also falls back to the form', async () => {
    server.stop(true);
    try {
      expect(await auth().restoreSession()).toBe(false);
      expect(auth().isAuthenticated).toBe(false);
      expect(auth().connectionStatus).toBe('disconnected');
    } finally {
      server = Bun.serve({ port: server.port, fetch: hub });
    }
  });
});

describe('saved key sessions', () => {
  const remember = () => {
    obfuscatedStorage.setItem(STORAGE_KEY_AUTH, {
      state: {
        apiBase: `http://127.0.0.1:${server.port}`,
        managementKey: 'hub-key',
        rememberPassword: true,
      },
      version: 0,
    });
    values.set('isLoggedIn', 'true');
    return useAuthStore.persist.rehydrate();
  };

  test('restore with the saved key, not a keyless probe', async () => {
    await remember();
    expect(auth().hasRestorableSession()).toBe(true);

    expect(await auth().restoreSession()).toBe(true);

    expect(requests).toEqual(['Bearer hub-key']);
    expect(auth().sessionKind).toBe('key');
    expect(values.get('isLoggedIn')).toBe('true');
  });

  test('a rejected saved key shows the form without a keyless retry', async () => {
    trusted = true;
    await remember();
    useAuthStore.setState({ managementKey: 'stale-key' });

    expect(await auth().restoreSession()).toBe(false);

    expect(requests).toEqual(['Bearer stale-key']);
    expect(auth().isAuthenticated).toBe(false);
  });
});

describe('leaving a keyless session', () => {
  test('logout does not auto-connect again in the same page load', async () => {
    await auth().restoreSession();
    auth().logout();

    expect(auth().willProbeKeyless()).toBe(false);
    expect(await auth().restoreSession()).toBe(false);
    expect(requests).toEqual([null]);
    expect(auth().isAuthenticated).toBe(false);
  });

  test('a 401 after connecting falls back to the login form', async () => {
    await auth().restoreSession();
    trusted = false;

    await expect(apiClient.get('/config')).rejects.toMatchObject({ status: 401 });

    expect(auth().isAuthenticated).toBe(false);
    expect(auth().sessionKind).toBeNull();
    expect(await auth().restoreSession()).toBe(false);
    expect(requests).toEqual([null, null]);
  });
});
