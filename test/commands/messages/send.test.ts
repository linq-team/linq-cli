import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Config } from '@oclif/core';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import MessagesSend from '../../../src/commands/messages/send.js';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

function createMockResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('messages send', () => {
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

  it('sends message to existing chat', async () => {
    mockFetch.mockResolvedValue(
      createMockResponse(202, {
        chat_id: 'chat-123',
        message: {
          id: 'msg-456',
          delivery_status: 'sent',
          is_read: false,
          parts: [{ type: 'text', value: 'Hello!', reactions: null }],
          sent_at: '2024-01-15T10:00:00Z',
        },
      })
    );

    const config = await Config.load({ root: process.cwd() });
    const cmd = new MessagesSend(
      ['chat-123', '--message', 'Hello!'],
      config
    );
    await cmd.run();

    expect(mockFetch).toHaveBeenCalledOnce();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe('https://api.linqapp.com/api/partner/v3/chats/chat-123/messages');
    expect((init as RequestInit).method).toBe('POST');

    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.message.parts[0].value).toBe('Hello!');
  });

  it('includes effect when specified', async () => {
    mockFetch.mockResolvedValue(
      createMockResponse(202, {
        chat_id: 'chat-123',
        message: {
          id: 'msg-456',
          delivery_status: 'sent',
          is_read: false,
          parts: [{ type: 'text', value: 'Hello!', reactions: null }],
          sent_at: '2024-01-15T10:00:00Z',
        },
      })
    );

    const config = await Config.load({ root: process.cwd() });
    const cmd = new MessagesSend(
      ['chat-123', '--message', 'Wow!', '--effect', 'fireworks'],
      config
    );
    await cmd.run();

    const [, init] = mockFetch.mock.calls[0];
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.message.effect).toEqual({ type: 'screen', name: 'fireworks' });
  });

  it('includes reply-to when specified', async () => {
    mockFetch.mockResolvedValue(
      createMockResponse(202, {
        chat_id: 'chat-123',
        message: {
          id: 'msg-456',
          delivery_status: 'sent',
          is_read: false,
          parts: [{ type: 'text', value: 'Hello!', reactions: null }],
          sent_at: '2024-01-15T10:00:00Z',
        },
      })
    );

    const config = await Config.load({ root: process.cwd() });
    const cmd = new MessagesSend(
      ['chat-123', '--message', 'Reply', '--reply-to', 'original-msg-id'],
      config
    );
    await cmd.run();

    const [, init] = mockFetch.mock.calls[0];
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.message.reply_to).toEqual({ message_id: 'original-msg-id', part_index: 0 });
  });

  it('requires chat ID argument', async () => {
    const config = await Config.load({ root: process.cwd() });
    const cmd = new MessagesSend(['--message', 'Hello!'], config);

    await expect(cmd.run()).rejects.toThrow('Missing 1 required arg');
  });

  it('retries a lost answer with the same idempotency key', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValueOnce(
      createMockResponse(202, {
        chat_id: 'chat-123',
        message: {
          id: 'msg-456',
          delivery_status: 'sent',
          is_read: false,
          parts: [{ type: 'text', value: 'Hello!', reactions: null }],
          sent_at: '2024-01-15T10:00:00Z',
        },
      })
    );

    const config = await Config.load({ root: process.cwd() });
    await new MessagesSend(['chat-123', '--message', 'Hello!'], config).run();

    const keys = mockFetch.mock.calls.map(([, init]) => new Headers(init.headers).get('idempotency-key'));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });
});
