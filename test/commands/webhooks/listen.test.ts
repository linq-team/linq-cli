import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Config } from '@oclif/core';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import * as crypto from 'node:crypto';

// Mock 'ws' module before importing listen command — must be hoisted
vi.mock('ws', () => {
  function MockWS(url: string) {
    return (globalThis as any).__createMockWS(url);
  }
  MockWS.CLOSED = 3;
  return { default: MockWS, __esModule: true };
});

import WebhooksListen from '../../../src/commands/webhooks/listen.js';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

interface MockWS {
  url: string;
  readyState: number;
  send: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  _listeners: Record<string, Array<{ handler: Function; once: boolean }>>;
  _emit: (event: string, data?: unknown) => void;
}

let lastMockWs: MockWS | null = null;
let wsMessages: Record<string, unknown>[] = [];

function signedRelayMessage(payload: string, secret = 'test-secret', timestamp = String(Math.floor(Date.now() / 1000))) {
  const id = 'msg_test';
  const signature = crypto.createHmac('sha256', Buffer.from(secret, 'base64url'))
    .update(`${id}.${timestamp}.${payload}`).digest('base64');
  return {
    payload,
    headers: {
      'webhook-id': id,
      'webhook-timestamp': timestamp,
      'webhook-signature': `v1,${signature}`,
    },
  };
}

function createMockWS(url: string): MockWS {
  const listeners: Record<string, Array<{ handler: Function; once: boolean }>> = {};

  const ws: MockWS = {
    url,
    readyState: 0,
    send: vi.fn((data: string) => {
      const parsed = JSON.parse(data);
      if (parsed.action === 'init') {
        queueMicrotask(() => {
          ws._emit('message', { data: JSON.stringify({ connectionId: 'test-conn-id' }) });
          // Delay events so setupMessageHandler is called first
          setTimeout(() => {
            if (ws.readyState === 3) return; // a closed socket sends nothing
            for (const msg of wsMessages) {
              ws._emit('message', { data: JSON.stringify(msg) });
            }
          }, 10);
        });
      }
    }),
    close: vi.fn(() => {
      ws.readyState = 3;
      ws._emit('close', { code: 1000, reason: '' });
    }),
    addEventListener: vi.fn((event: string, handler: Function, opts?: { once?: boolean }) => {
      if (!listeners[event]) listeners[event] = [];
      listeners[event].push({ handler, once: opts?.once ?? false });
    }),
    _listeners: listeners,
    _emit(event: string, data?: unknown) {
      const handlers = listeners[event] || [];
      const toRemove: number[] = [];
      for (let i = 0; i < handlers.length; i++) {
        handlers[i].handler(data);
        if (handlers[i].once) toRemove.push(i);
      }
      for (let i = toRemove.length - 1; i >= 0; i--) {
        handlers.splice(toRemove[i], 1);
      }
    },
  };

  queueMicrotask(() => {
    ws.readyState = 1;
    ws._emit('open');
  });

  lastMockWs = ws;
  return ws;
}

// Register the factory on globalThis so the vi.mock('ws') factory can use it
(globalThis as any).__createMockWS = createMockWS;

function createMockResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('webhooks listen', { timeout: 15000 }, () => {
  let tempDir: string;
  let originalHome: string | undefined;
  let originalRelayUrl: string | undefined;
  let originalWsUrl: string | undefined;
  let logs: string[];

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'linq-test-'));
    originalHome = process.env.HOME;
    originalRelayUrl = process.env.LINQ_RELAY_URL;
    originalWsUrl = process.env.LINQ_RELAY_WS_URL;
    process.env.HOME = tempDir;
    process.env.LINQ_RELAY_URL = 'https://test-relay.example.com';
    process.env.LINQ_RELAY_WS_URL = 'wss://test-ws.example.com';
    mockFetch.mockReset();
    lastMockWs = null;
    wsMessages = [];
    logs = [];

    const configDir = path.join(tempDir, '.linq');
    await fs.mkdir(configDir, { recursive: true });
    await fs.writeFile(
      path.join(configDir, 'config.json'),
      JSON.stringify({
        profile: 'default',
        profiles: { default: { token: 'test-token-123' } },
      })
    );
  });

  afterEach(async () => {
    process.env.HOME = originalHome;
    if (originalRelayUrl === undefined) delete process.env.LINQ_RELAY_URL;
    else process.env.LINQ_RELAY_URL = originalRelayUrl;
    if (originalWsUrl === undefined) delete process.env.LINQ_RELAY_WS_URL;
    else process.env.LINQ_RELAY_WS_URL = originalWsUrl;
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  function captureOutput(cmd: WebhooksListen): void {
    cmd.log = (...args: string[]) => { logs.push(args.join(' ')); };
  }

  function setupApiMocks() {
    mockFetch.mockImplementation(async (urlArg: string, initArg?: RequestInit) => {
      const url = urlArg;
      const method = initArg?.method ?? 'GET';

      if (url.endsWith('/v3/webhook-events')) {
        return createMockResponse(200, { doc_url: 'https://docs.linqapp.com/guides/webhooks/events', events: ['message.received', 'message.sent', 'poll.vote.added'] });
      }

      if (url.includes('/webhook-subscriptions') && !url.includes('/webhook-subscriptions/') && method === 'POST') {
        return createMockResponse(201, {
          id: 'wh_test123',
          created_at: '2024-01-15T10:00:00Z',
          is_active: true,
          signing_secret: 'test-secret',
          subscribed_events: ['message.received', 'message.sent'],
          target_url: 'https://test-relay.example.com/relay/test-conn-id',
          updated_at: '2024-01-15T10:00:00Z',
        });
      }
      if (url.includes('/webhook-subscriptions/') && method === 'DELETE') {
        return createMockResponse(200, {});
      }
      return createMockResponse(404, {});
    });
  }

  /** Start command, wait for events, then shut it down cleanly. */
  const until = (check: () => void) => vi.waitFor(check, { timeout: 5000, interval: 5 });
  const listening = () => until(() => expect(logs.join('\n')).toContain('Listening for events'));

  async function runAndShutdown(cmd: WebhooksListen) {
    const promise = cmd.run();
    await listening();
    // The mock relay sends its events 10 ms after it connects
    await new Promise((r) => setTimeout(r, 50));
    // Trigger graceful shutdown so listenLoop exits
    await (cmd as unknown as { cleanup(): Promise<void> }).cleanup();
    await promise;
  }

  it('connects via WebSocket, creates webhook, and receives events', async () => {
    wsMessages = [
      signedRelayMessage(JSON.stringify({ event_type: 'message.received', message: { id: 'msg_1', body: 'Hello' } })),
      signedRelayMessage(JSON.stringify({ event_type: 'message.sent', message: { id: 'msg_2', body: 'World' } })),
    ];
    setupApiMocks();

    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksListen([], config);
    captureOutput(cmd);
    await runAndShutdown(cmd);

    const output = logs.join('\n');
    expect(output).toContain('Connected to relay');
    expect(output).toContain('Webhook created: wh_test123');
    expect(output).toContain('Listening for events');
    expect(output).toContain('message.received');
    expect(output).toContain('message.sent');
  });

  it('passes token in WebSocket URL', async () => {
    wsMessages = [];
    setupApiMocks();

    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksListen([], config);
    captureOutput(cmd);
    await runAndShutdown(cmd);

    expect(lastMockWs!.url).toContain('token=test-token-123');
  });

  it('sends init action on connect', async () => {
    wsMessages = [];
    setupApiMocks();

    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksListen([], config);
    captureOutput(cmd);
    await runAndShutdown(cmd);

    expect(lastMockWs!.send).toHaveBeenCalledWith(JSON.stringify({ action: 'init' }));
  });

  it('creates webhook with connectionId-based target URL', async () => {
    wsMessages = [];
    setupApiMocks();

    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksListen([], config);
    captureOutput(cmd);
    await runAndShutdown(cmd);

    const postCall = mockFetch.mock.calls.find(([urlArg, initArg]: [string, RequestInit?]) => {
      return urlArg.includes('/webhook-subscriptions') && !urlArg.includes('/webhook-subscriptions/') && initArg?.method === 'POST';
    });
    expect(postCall).toBeDefined();
    const body = postCall![1] as RequestInit;
    const bodyText = body.body as string;
    expect(bodyText).toContain('test-conn-id');
    expect(JSON.parse(bodyText).target_url).toBe('https://test-relay.example.com/relay/test-conn-id?format=signed');
  });

  function subscription(id: string, hoursOld: number, target: string) {
    const time = new Date(Date.now() - hoursOld * 3_600_000).toISOString();
    return { id, target_url: target, subscribed_events: ['message.received'], is_active: true, created_at: time, updated_at: time };
  }

  const deletedIds = () => mockFetch.mock.calls
    .filter(([, init]: [string, RequestInit?]) => init?.method === 'DELETE')
    .map(([url]: [string]) => url.split('/').pop());

  const postCount = () => mockFetch.mock.calls
    .filter(([, init]: [string, RequestInit?]) => init?.method === 'POST').length;

  it('waits for the delete when the exit signal arrives twice', async () => {
    setupApiMocks();
    const api = mockFetch.getMockImplementation()!;
    let deleted = false;
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        await new Promise((r) => setTimeout(r, 50));
        deleted = true;
      }
      return api(url, init);
    });

    const cmd = new WebhooksListen([], await Config.load({ root: process.cwd() }));
    captureOutput(cmd);
    const promise = cmd.run();
    await listening();
    const { cleanup } = cmd as unknown as { cleanup(): Promise<void> };
    void cleanup.call(cmd);
    await cleanup.call(cmd);
    expect(deleted).toBe(true);
    await promise;
    expect(deletedIds()).toEqual(['wh_test123']);
  });

  it('deletes a subscription that was still being created', async () => {
    setupApiMocks();
    const api = mockFetch.getMockImplementation()!;
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') await new Promise((r) => setTimeout(r, 100));
      return api(url, init);
    });

    const cmd = new WebhooksListen([], await Config.load({ root: process.cwd() }));
    captureOutput(cmd);
    const promise = cmd.run();
    await until(() => expect(postCount()).toBe(1));
    await (cmd as unknown as { cleanup(): Promise<void> }).cleanup();
    await promise;
    expect(deletedIds()).toEqual(['wh_test123']);
  });

  it('removes only relay subscriptions that are over a day old', async () => {
    setupApiMocks();
    const api = mockFetch.getMockImplementation()!;
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/webhook-subscriptions') && (init?.method ?? 'GET').toUpperCase() === 'GET') {
        return createMockResponse(200, { subscriptions: [
          subscription('wh_old', 25, 'https://test-relay.example.com/relay/a?format=signed'),
          subscription('wh_recent', 23, 'https://test-relay.example.com/relay/b?format=signed'),
          subscription('wh_own_server', 900, 'https://example.com/relay/c'),
        ] });
      }
      return api(url, init);
    });

    const cmd = new WebhooksListen([], await Config.load({ root: process.cwd() }));
    captureOutput(cmd);
    cmd.logToStderr = () => {};
    const promise = cmd.run();
    await until(() => expect(deletedIds()).toContain('wh_old'));
    await (cmd as unknown as { cleanup(): Promise<void> }).cleanup();
    await promise;
    expect(deletedIds().sort()).toEqual(['wh_old', 'wh_test123']);
  });

  it('creates a new subscription when the old one is gone after a reconnect', async () => {
    setupApiMocks();
    const cmd = new WebhooksListen([], await Config.load({ root: process.cwd() }));
    captureOutput(cmd);
    const promise = cmd.run();
    await listening();
    lastMockWs!.close(); // the update of wh_test123 answers 404
    await until(() => expect(postCount()).toBe(2));
    await (cmd as unknown as { cleanup(): Promise<void> }).cleanup();
    await promise;
    expect(postCount()).toBe(2);
  });

  it('creates no subscription when the relay answers after the command was stopped', async () => {
    setupApiMocks();
    (globalThis as any).__createMockWS = (url: string) => {
      const ws = createMockWS(url);
      ws.send = vi.fn(); // the answer comes later
      return ws;
    };
    try {
      const cmd = new WebhooksListen([], await Config.load({ root: process.cwd() }));
      captureOutput(cmd);
      const promise = cmd.run();
      await until(() => expect(lastMockWs?.send).toHaveBeenCalled());
      await (cmd as unknown as { cleanup(): Promise<void> }).cleanup();
      lastMockWs!._emit('message', { data: JSON.stringify({ connectionId: 'test-conn-id' }) });
      await promise;
      expect(postCount()).toBe(0);
    } finally {
      (globalThis as any).__createMockWS = createMockWS;
    }
  });

  it('tries again on the next reconnect when creating a new subscription fails', async () => {
    setupApiMocks();
    const api = mockFetch.getMockImplementation()!;
    mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && postCount() === 2) return createMockResponse(400, { error: { message: 'refused' } });
      return api(url, init);
    });
    const cmd = new WebhooksListen([], await Config.load({ root: process.cwd() }));
    captureOutput(cmd);
    const promise = cmd.run();
    await listening();
    lastMockWs!.close(); // the update of wh_test123 answers 404
    await until(() => expect(logs.join('\n')).toContain('Reconnect failed'));
    lastMockWs!.close();
    await until(() => expect(postCount()).toBe(3));
    await (cmd as unknown as { cleanup(): Promise<void> }).cleanup();
    await promise;
    expect(postCount()).toBe(3);
  });

  // TODO: This test needs per-test ws module mocking which vi.mock doesn't support
  it.skip('handles authentication failure via WebSocket close code 4001', async () => {
    // Override mock to simulate auth rejection
    const origWS = globalThis.WebSocket;
    function AuthFailWS(url: string) {
      const ws = createMockWS(url);
      // Intercept: close with 4001 instead of opening normally
      const origEmit = ws._emit.bind(ws);
      ws._emit = (event: string, data?: unknown) => {
        if (event === 'open') {
          queueMicrotask(() => {
            ws.readyState = 3;
            origEmit('close', { code: 4001, reason: 'Unauthorized' });
          });
          return;
        }
        origEmit(event, data);
      };
      return ws;
    }
    AuthFailWS.CLOSED = 3;
    vi.stubGlobal('WebSocket', AuthFailWS);

    setupApiMocks();
    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksListen([], config);
    captureOutput(cmd);

    await expect(cmd.run()).rejects.toThrow('Authentication failed');

    vi.stubGlobal('WebSocket', origWS);
  });

  it('filters events when --events flag is used', async () => {
    wsMessages = [
      signedRelayMessage(JSON.stringify({ event_type: 'message.received', message: { id: 'msg_1', body: 'Hello' } })),
      signedRelayMessage(JSON.stringify({ event_type: 'message.sent', message: { id: 'msg_2', body: 'World' } })),
      signedRelayMessage(JSON.stringify({ event_type: 'chat.created', chat: { id: 'chat_1' } })),
    ];
    setupApiMocks();

    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksListen(['--events', 'message.received'], config);
    captureOutput(cmd);
    await runAndShutdown(cmd);

    const output = logs.join('\n');
    expect(output).toContain('message.received');
    const chatLogLines = logs.filter((l) => l.includes('[chat.created]'));
    expect(chatLogLines).toHaveLength(0);
  });

  it('ignores a trailing comma in --events', async () => {
    wsMessages = [
      signedRelayMessage(JSON.stringify({ event_type: 'message.received', message: { id: 'msg_1', body: 'Hello' } })),
      signedRelayMessage(JSON.stringify({ event_type: 'chat.created', chat: { id: 'chat_1' } })),
    ];
    setupApiMocks();

    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksListen(['--events', 'message.received,'], config);
    captureOutput(cmd);
    await runAndShutdown(cmd);

    const create = mockFetch.mock.calls.find(
      ([urlArg, initArg]: [string, RequestInit?]) => urlArg.endsWith('/webhook-subscriptions') && initArg?.method === 'POST'
    );
    expect(JSON.parse(create![1].body as string).subscribed_events).toEqual(['message.received']);
    expect(logs.filter((l) => l.includes('[chat.created]'))).toHaveLength(0);
  });

  it('rejects an events list with no event names', async () => {
    setupApiMocks();
    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksListen(['--events', ','], config);
    captureOutput(cmd);
    await expect(cmd.run()).rejects.toThrow('EEXIT: 1');
    expect(logs.join('\n')).toContain('No events given');
  });

  it('outputs raw JSON with --json flag', async () => {
    wsMessages = [
      signedRelayMessage(JSON.stringify({ event_type: 'message.received', message: { id: 'msg_1', body: 'Hello' } })),
    ];
    setupApiMocks();

    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksListen(['--json'], config);
    captureOutput(cmd);
    await runAndShutdown(cmd);

    const jsonLines = logs.filter((l) => l.includes('"event_type"'));
    expect(jsonLines.length).toBeGreaterThan(0);
    const parsed = JSON.parse(jsonLines[0]);
    expect(parsed.event_type).toBe('message.received');
    expect(parsed.message.id).toBe('msg_1');
  });

  it('ignores unsigned, forged, altered and stale relay input before local forwarding', async () => {
    const payload = JSON.stringify({ event_type: 'message.received', message: { id: 'genuine' } });
    wsMessages = [
      JSON.parse(payload),
      signedRelayMessage(payload, 'different-secret'),
      { ...signedRelayMessage(payload), payload: JSON.stringify({ event_type: 'message.received', message: { id: 'forged' } }) },
      signedRelayMessage(payload, 'test-secret', String(Math.floor(Date.now() / 1000) - 301)),
    ];
    setupApiMocks();

    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksListen(['--forward-to', 'http://localhost:3000/webhook'], config);
    captureOutput(cmd);
    await runAndShutdown(cmd);

    expect(mockFetch.mock.calls.filter(([urlArg]: [string]) => urlArg === 'http://localhost:3000/webhook')).toHaveLength(0);
    expect(logs.join('\n')).toContain('0 events received');
  });

  it('forwards the exact verified payload', async () => {
    const payload = '{ "event_type": "message.received", "message": { "id": "genuine" } }';
    wsMessages = [signedRelayMessage(payload)];
    setupApiMocks();

    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksListen(['--forward-to', 'http://localhost:3000/webhook'], config);
    captureOutput(cmd);
    await runAndShutdown(cmd);

    const forwardCalls = mockFetch.mock.calls.filter(([urlArg]: [string]) => urlArg === 'http://localhost:3000/webhook');
    expect(forwardCalls).toHaveLength(1);
    expect(forwardCalls[0][1].body).toBe(payload);
    expect(forwardCalls[0][1].headers['webhook-signature']).toMatch(/^v1,/);
  });

  it('rejects invalid event names', async () => {
    const config = await Config.load({ root: process.cwd() });
    setupApiMocks();
    const cmd = new WebhooksListen(['--events', 'invalid.event'], config);
    captureOutput(cmd);
    await expect(cmd.run()).rejects.toThrow('EEXIT: 1');
  });

  it('requires authentication token', async () => {
    const configDir = path.join(tempDir, '.linq');
    await fs.writeFile(
      path.join(configDir, 'config.json'),
      JSON.stringify({ profile: 'default', profiles: { default: {} } })
    );

    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksListen([], config);
    captureOutput(cmd);
    await expect(cmd.run()).rejects.toThrow('Not logged in');
  });
});
