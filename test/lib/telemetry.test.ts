import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Config } from '@oclif/core';
import * as Sentry from '@sentry/node';
import {
  addBreadcrumb,
  captureError,
  finishCommandSpan,
  initTelemetry,
  startCommandSpan,
} from '../../src/lib/telemetry.js';
import MessagesSend from '../../src/commands/messages/send.js';

describe('telemetry payloads', () => {
  const originalHome = process.env.HOME;
  const originalTelemetry = process.env.LINQ_TELEMETRY;
  let tempDir: string;
  let sent: unknown[] = [];

  beforeAll(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'linq-telemetry-'));
    process.env.HOME = tempDir;
    delete process.env.LINQ_TELEMETRY;
    await initTelemetry({ environment: 'test' });

    const transport = Sentry.getClient()!.getTransport()!;
    vi.spyOn(transport, 'send').mockImplementation(async (envelope) => {
      sent.push(envelope);
      return { statusCode: 200 };
    });
  });

  beforeEach(() => {
    sent = [];
    Sentry.getIsolationScope().clearBreadcrumbs();
  });

  afterAll(async () => {
    await Sentry.close(200);
    process.env.HOME = originalHome;
    if (originalTelemetry !== undefined) process.env.LINQ_TELEMETRY = originalTelemetry;
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  async function payload(): Promise<string> {
    await Sentry.flush(1000);
    expect(sent.length).toBeGreaterThan(0);
    // Frames quote surrounding source lines, which here are this file's literals.
    const sourceLines = ['pre_context', 'context_line', 'post_context'];
    return JSON.stringify(sent, (key, value) => (sourceLines.includes(key) ? undefined : value));
  }

  it('reports the error class and stack only', async () => {
    const body = 'EXAMPLETEXT list:\n1. Meet at Cafe (Jan 1)\n   at Park (Jan 2)';
    const cmd = new MessagesSend(
      ['CHAT_ID', body, '--message', 'x'],
      await Config.load({ root: process.cwd() })
    );
    const error = await cmd.run().catch((e: unknown) => e);
    expect((error as Error).message).toContain('EXAMPLETEXT');

    captureError(error);

    const out = await payload();
    expect(out).not.toMatch(/EXAMPLETEXT|Jan 1|Jan 2/);
    expect(out).toContain('UnexpectedArgsError');
    expect(out).toContain('MessagesSend.run');
  });

  it('handles error causes and non-Error objects', async () => {
    captureError(new Error('EXAMPLEOUTER', { cause: new Error('EXAMPLECAUSE') }));
    captureError({ status: 400, message: 'EXAMPLEOBJECT' });

    expect(await payload()).not.toContain('EXAMPLE');
  });

  it('keeps only our own breadcrumbs', async () => {
    startCommandSpan('tokens:show');
    console.log('EXAMPLETOKEN');
    await fetch('http://127.0.0.1:1/chats?from=EXAMPLEPHONE').catch(() => {});
    addBreadcrumb('Contact added');
    finishCommandSpan('ok');

    const out = await payload();
    expect(out).not.toContain('EXAMPLE');
    expect(out).toContain('Contact added');
  });

  it('strips token and phone from breadcrumbs on error events', async () => {
    addBreadcrumb('Account created', { phone: 'EXAMPLEPHONE', token: 'EXAMPLETOKEN' });
    captureError(new Error('failed'));

    const out = await payload();
    expect(out).toContain('Account created');
    expect(out).not.toContain('EXAMPLE');
  });
});
