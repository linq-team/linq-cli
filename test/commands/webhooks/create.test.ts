import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Config } from '@oclif/core';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import WebhooksCreate from '../../../src/commands/webhooks/create.js';
import { CATALOG_EVENTS, callsExcludingCatalog, mockWithEventCatalog } from '../../helpers/webhook-events.js';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

function createMockResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('webhooks create', () => {
  let tempDir: string;
  let originalHome: string | undefined;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'linq-test-'));
    originalHome = process.env.HOME;
    process.env.HOME = tempDir;
    mockFetch.mockReset();

    const configDir = path.join(tempDir, '.linq');
    await fs.mkdir(configDir, { recursive: true });
    await fs.writeFile(
      path.join(configDir, 'config.json'),
      JSON.stringify({ profile: 'default', profiles: { default: { token: 'test-token' } } })
    );
  });

  afterEach(async () => {
    process.env.HOME = originalHome;
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('creates webhook with specified events', async () => {
    mockWithEventCatalog(mockFetch, () =>
      createMockResponse(201, {
        id: 'webhook-123',
        created_at: '2024-01-15T10:00:00Z',
        is_active: true,
        signing_secret: 'secret-123',
        subscribed_events: ['message.received', 'message.sent'],
        target_url: 'https://example.com/webhook',
        updated_at: '2024-01-15T10:00:00Z',
      })
    );

    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksCreate(
      ['--url', 'https://example.com/webhook', '--events', 'message.received,message.sent'],
      config
    );
    await cmd.run();

    expect(callsExcludingCatalog(mockFetch)).toHaveLength(1);
    const [url, init] = callsExcludingCatalog(mockFetch)[0];
    expect(url).toBe('https://api.linqapp.com/api/partner/v3/webhook-subscriptions');
    expect((init as RequestInit).method).toBe('POST');

    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.target_url).toBe('https://example.com/webhook');
    expect(body.subscribed_events).toEqual(['message.received', 'message.sent']);
  });

  it('creates webhook with all events', async () => {
    mockWithEventCatalog(mockFetch, () =>
      createMockResponse(201, {
        id: 'webhook-123',
        created_at: '2024-01-15T10:00:00Z',
        is_active: true,
        signing_secret: 'secret-123',
        subscribed_events: ['message.sent', 'message.received'],
        target_url: 'https://example.com/webhook',
        updated_at: '2024-01-15T10:00:00Z',
      })
    );

    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksCreate(
      ['--url', 'https://example.com/webhook', '--all-events'],
      config
    );
    await cmd.run();

    const [, init] = callsExcludingCatalog(mockFetch)[0];
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.subscribed_events).toEqual(CATALOG_EVENTS);
  });

  it('accepts events the API lists, including ones newer than this CLI', async () => {
    mockWithEventCatalog(mockFetch, () =>
      createMockResponse(201, {
        id: 'webhook-123',
        created_at: '2024-01-15T10:00:00Z',
        is_active: true,
        signing_secret: 'secret-123',
        subscribed_events: ['poll.vote.added'],
        target_url: 'https://example.com/webhook',
        updated_at: '2024-01-15T10:00:00Z',
      })
    );

    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksCreate(['--url', 'https://example.com/webhook', '--events', 'poll.vote.added'], config);
    await cmd.run();

    const [, init] = callsExcludingCatalog(mockFetch)[0];
    expect(JSON.parse((init as RequestInit).body as string).subscribed_events).toEqual(['poll.vote.added']);
  });

  it('rejects events the API does not list without creating', async () => {
    mockWithEventCatalog(mockFetch, () => createMockResponse(201, {}));

    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksCreate(['--url', 'https://example.com/webhook', '--events', 'message.received,not.real'], config);

    await expect(cmd.run()).rejects.toThrow('Invalid event: not.real');
    expect(callsExcludingCatalog(mockFetch)).toHaveLength(0);
  });

  it('rejects an events list with no event names', async () => {
    mockWithEventCatalog(mockFetch, () => createMockResponse(201, {}));

    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksCreate(['--url', 'https://example.com/webhook', '--events', ','], config);

    await expect(cmd.run()).rejects.toThrow('No events given');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('requires url flag', async () => {
    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksCreate(['--events', 'message.received'], config);

    await expect(cmd.run()).rejects.toThrow('Missing required flag url');
  });

  it('requires events or all-events flag', async () => {
    const config = await Config.load({ root: process.cwd() });
    const cmd = new WebhooksCreate(['--url', 'https://example.com/webhook'], config);

    await expect(cmd.run()).rejects.toThrow('Either --events or --all-events is required');
  });
});
