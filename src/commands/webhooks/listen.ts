import { Flags } from '@oclif/core';
import { bail } from '../../lib/errors.js';
import chalk from 'chalk';
import WebSocket from 'ws';
import { BaseCommand } from '../../lib/base-command.js';
import { loadConfig, requireToken } from '../../lib/config.js';
import Linq from '@linqapp/sdk';
import { createApiClient } from '../../lib/api-client.js';
import { formatLogLine } from '../../lib/webhook-format.js';
import {
  fetchWebhookEvents,
  findInvalidEvents,
  NO_EVENTS_MESSAGE,
  parseEventList,
  type WebhookEventType,
} from '../../lib/webhook-events.js';
import * as crypto from 'node:crypto';

/**
 * Derive the HMAC key from a signing secret, matching the production dispatcher's
 * decodeSigningSecret exactly (webhook-service/internal/dispatcher/dispatcher.go).
 *
 * New secrets are `whsec_<base64>`; legacy ones are bare URL-safe base64. Go's
 * decoders reject invalid characters, while Node's are lenient and silently drop
 * them — so the charset is checked explicitly to keep the two implementations in
 * step. Anything that is not valid base64 falls back to its raw bytes.
 */
function decodeSigningSecret(secret: string): Buffer {
  const raw = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
  const body = raw.replace(/=+$/, '');
  if (body.length > 0 && /^[A-Za-z0-9+/]+$/.test(body)) {
    return Buffer.from(raw, 'base64');
  }
  if (body.length > 0 && /^[A-Za-z0-9\-_]+$/.test(body)) {
    return Buffer.from(raw, 'base64url');
  }
  return Buffer.from(raw, 'utf8');
}

interface WebhookEvent {
  event_type?: string;
  [key: string]: unknown;
}

// format=signed asks the relay to pass the original body and its signature
// headers through, so events can be verified before they are trusted.
function relayTarget(relayUrl: string, connectionId: string): string {
  return `${relayUrl}/relay/${connectionId}?format=signed`;
}

function verifiedRelayPayload(message: unknown, secret: string | null): string | null {
  if (!secret || typeof message !== 'object' || message === null ||
      !('payload' in message) || typeof message.payload !== 'string' ||
      !('headers' in message) || typeof message.headers !== 'object' || message.headers === null) {
    return null;
  }

  const headers = message.headers;
  if (!('webhook-id' in headers) || typeof headers['webhook-id'] !== 'string' ||
      !('webhook-timestamp' in headers) || typeof headers['webhook-timestamp'] !== 'string' ||
      !('webhook-signature' in headers) || typeof headers['webhook-signature'] !== 'string') {
    return null;
  }

  const id = headers['webhook-id'];
  const timestamp = headers['webhook-timestamp'];
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!id || !/^\d+$/.test(timestamp) || !Number.isFinite(age) || age > 300) {
    return null;
  }

  const expected = crypto.createHmac('sha256', decodeSigningSecret(secret))
    .update(`${id}.${timestamp}.${message.payload}`).digest();
  const valid = headers['webhook-signature'].split(' ').some((signature) => {
    if (!signature.startsWith('v1,')) return false;
    const actual = Buffer.from(signature.slice(3), 'base64');
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  });
  return valid ? message.payload : null;
}

const DEFAULT_WS_URL = 'wss://9r8ugjg4s0.execute-api.us-east-1.amazonaws.com/prod';
const DEFAULT_RELAY_URL = 'https://webhook.linqapp.com';
const MAX_RECONNECT_DELAY = 30_000;
const CLEANUP_TIMEOUT = 5_000;
// The relay closes every connection within 2 hours, and each reconnect updates
// the subscription, so one that is a day old has no listener.
const STALE_SUBSCRIPTION_AGE = 24 * 60 * 60 * 1000;

export default class WebhooksListen extends BaseCommand {
  static override description =
    'Stream live webhook events to your terminal. Use --forward-to to also relay them to a local HTTP server.';

  static override examples = [
    '<%= config.bin %> <%= command.id %>',
    '<%= config.bin %> <%= command.id %> --events message.received,message.sent',
    '<%= config.bin %> <%= command.id %> --forward-to http://localhost:3000/webhook',
    '<%= config.bin %> <%= command.id %> --json',
  ];

  static override flags = {
    events: Flags.string({
      description: 'Comma-separated list of events to subscribe to (default: all). Run `linq webhooks events` to see available events.',
    }),
    'forward-to': Flags.string({
      char: 'f',
      description: 'Forward events to a local URL (e.g. http://localhost:3000/webhook)',
    }),
    profile: Flags.string({
      description: 'Config profile to use',
    }),
    token: Flags.string({
      char: 't',
      description: 'API token (overrides stored token)',
    }),
    json: Flags.boolean({
      description: 'Output raw JSON instead of structured log format',
      default: false,
    }),
  };

  private webhookId: string | null = null;
  private signingSecret: string | null = null;
  private creating: Promise<void> | null = null;
  private client: ReturnType<typeof createApiClient> | null = null;
  private ws: WebSocket | null = null;
  private shuttingDown = false;
  private eventCount = 0;
  private forwardCount = 0;
  private startedAt = Date.now();
  // Cached so private methods (which run outside the run() closure) can
  // route errors through the right output mode.
  private jsonMode = false;

  async run(): Promise<void> {
    const { flags } = await this.parse(WebhooksListen);
    this.jsonMode = flags.json;

    const config = await loadConfig(flags.profile);
    const token = requireToken(flags.token, config);
    this.client = createApiClient(token);

    const forwardTo = flags['forward-to'];

    let validEvents: WebhookEventType[];
    try {
      validEvents = await fetchWebhookEvents(this.client);
    } catch (e) {
      bail(this, flags.json, e);
    }

    let subscribedEvents: WebhookEventType[];
    if (flags.events) {
      const eventList = parseEventList(flags.events);
      if (eventList.length === 0) {
        this.log(chalk.red(`\n  ${NO_EVENTS_MESSAGE}\n`));
        this.exit(1);
      }
      const invalid = findInvalidEvents(eventList, validEvents);
      if (invalid.length > 0) {
        this.log(chalk.red(`\n  Unknown event${invalid.length > 1 ? 's' : ''}: ${invalid.join(', ')}\n`));
        this.log(`  Run ${chalk.cyan('linq webhooks events')} to see available event types.\n`);
        this.exit(1);
      }
      subscribedEvents = eventList as WebhookEventType[];
    } else {
      subscribedEvents = [...validEvents];
    }

    const eventFilter = flags.events ? parseEventList(flags.events) : null;

    // Validate forward URL if specified
    if (forwardTo) {
      try {
        new URL(forwardTo);
      } catch {
        this.log(chalk.red(`\n  Invalid forward URL: ${forwardTo}\n`));
        this.log(`  Example: ${chalk.cyan('--forward-to http://localhost:3000/webhook')}\n`);
        this.exit(1);
      }
    }

    const wsUrl = process.env.LINQ_RELAY_WS_URL || DEFAULT_WS_URL;
    const relayUrl = process.env.LINQ_RELAY_URL || DEFAULT_RELAY_URL;

    // Handle shutdown on any exit signal
    const shutdown = async () => {
      if (!this.shuttingDown) this.log('\nShutting down...');
      await this.cleanup();
      process.exit(0);
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    process.on('SIGHUP', shutdown);
    process.on('SIGQUIT', shutdown);
    process.on('uncaughtException', async (error) => {
      this.logToStderr(`Fatal error: ${error.message}`);
      await this.cleanup();
      process.exit(1);
    });
    process.on('unhandledRejection', async (reason) => {
      this.logToStderr(`Unhandled rejection: ${reason}`);
      await this.cleanup();
      process.exit(1);
    });

    try {
      this.log('Connecting to relay...');
      const connectionId = await this.connectWebSocket(wsUrl, token);
      if (this.shuttingDown) return;
      this.log('Connected to relay');

      // Create webhook subscription pointing to relay
      const webhookTarget = relayTarget(relayUrl, connectionId);
      this.creating = this.createWebhook(webhookTarget, subscribedEvents);
      await this.creating;
      if (this.shuttingDown) return;
      void this.removeStaleSubscriptions(relayUrl);

      this.log('');
      this.log(`Listening for events... ${chalk.dim('(Ctrl+C to stop)')}`);
      this.log(`Webhook ID: ${chalk.dim(this.webhookId || '–')}`);
      if (forwardTo) {
        this.log(`Forwarding to: ${chalk.cyan(forwardTo)}`);
      }
      this.log('');

      // Listen for events with auto-reconnect
      await this.listenLoop(wsUrl, token, relayUrl, subscribedEvents, eventFilter, flags.json, forwardTo);
    } catch (error) {
      if (this.shuttingDown) return;
      await this.cleanup();
      throw error;
    }
  }

  private connectWebSocket(wsUrl: string, token: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const url = `${wsUrl}?token=${encodeURIComponent(token)}`;
      const ws = new WebSocket(url);
      this.ws = ws;

      const timeout = setTimeout(() => {
        ws.close();
        reject(new Error('WebSocket connection timed out'));
      }, 10_000);

      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({ action: 'init' }));
      });

      ws.addEventListener('message', (event) => {
        try {
          const data = JSON.parse(typeof event.data === 'string' ? event.data : '');
          if (data.connectionId) {
            clearTimeout(timeout);
            resolve(data.connectionId);
          }
        } catch {
          // Ignore malformed messages during init
        }
      });

      ws.addEventListener('error', () => {
        clearTimeout(timeout);
        reject(new Error('Failed to connect to relay'));
      });

      ws.addEventListener('close', (event) => {
        clearTimeout(timeout);
        if (event.code === 4001) {
          reject(new Error('Authentication failed. Check your API token.'));
        }
      });
    });
  }

  private async listenLoop(
    wsUrl: string,
    token: string,
    relayUrl: string,
    subscribedEvents: WebhookEventType[],
    eventFilter: string[] | null,
    jsonOutput: boolean,
    forwardTo?: string,
  ): Promise<void> {
    let reconnectDelay = 1000;

    this.setupMessageHandler(eventFilter, jsonOutput, forwardTo);

    while (!this.shuttingDown) {
      // Wait for WebSocket to close
      await new Promise<void>((resolve) => {
        if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
          resolve();
          return;
        }
        this.ws.addEventListener('close', () => resolve(), { once: true });
      });

      if (this.shuttingDown) return;

      this.log(`Disconnected. Reconnecting in ${reconnectDelay / 1000}s...`);
      await new Promise((r) => setTimeout(r, reconnectDelay));
      reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY);

      if (this.shuttingDown) return;

      try {
        const connectionId = await this.connectWebSocket(wsUrl, token);
        if (this.shuttingDown) return;
        this.log('Reconnected to relay');
        reconnectDelay = 1000;

        // Update webhook target with new connectionId
        const webhookTarget = relayTarget(relayUrl, connectionId);
        await this.updateWebhookTarget(webhookTarget, subscribedEvents);

        this.setupMessageHandler(eventFilter, jsonOutput, forwardTo);
      } catch (error) {
        if (this.shuttingDown) return;
        this.log(`Reconnect failed: ${(error as Error).message}`);
      }
    }
  }

  private setupMessageHandler(
    eventFilter: string[] | null,
    jsonOutput: boolean,
    forwardTo?: string,
  ): void {
    if (!this.ws) return;

    this.ws.addEventListener('message', (event) => {
      try {
        const raw = typeof event.data === 'string' ? event.data : '';
        const message = JSON.parse(raw) as WebhookEvent;

        // Skip init response
        if ('connectionId' in message) return;

        const rawPayload = verifiedRelayPayload(message, this.signingSecret);
        if (rawPayload === null) {
          this.logToStderr('Warning: ignored relay event without a valid webhook signature');
          return;
        }
        const data = JSON.parse(rawPayload) as WebhookEvent;

        // Apply event filter
        if (eventFilter && data.event_type && !eventFilter.includes(data.event_type)) {
          return;
        }

        this.eventCount++;

        // Forward to local server if configured
        if (forwardTo) {
          this.forwardEvent(forwardTo, rawPayload, data, jsonOutput);
        } else if (jsonOutput) {
          this.log(JSON.stringify(data, null, 2));
        } else {
          this.log(formatLogLine(data));
        }
      } catch {
        this.logToStderr(`Warning: received unparseable message: ${String(event.data).slice(0, 200)}`);
      }
    });
  }

  private async forwardEvent(
    forwardTo: string,
    rawPayload: string,
    data: WebhookEvent,
    jsonOutput: boolean,
  ): Promise<void> {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const eventType = data.event_type || 'unknown';

    // Mirror production exactly. The dispatcher signs every delivery two ways:
    // Standard Webhooks (webhook-id / webhook-timestamp / webhook-signature) and
    // the deprecated legacy hex header. Forwarding only the legacy one meant a
    // handler written against `client.webhooks.unwrap()` — which requires the
    // Standard Webhooks headers — failed locally while working in production,
    // and the obvious fix for that is to delete the verification.
    // webhook-id must be unique per delivery; it is part of the signed content
    // and doubles as the idempotency key.
    const webhookId = `msg_${crypto.randomUUID().replace(/-/g, '')}`;

    let standardSignature = '';
    let legacySignature = '';
    if (this.signingSecret) {
      standardSignature =
        'v1,' +
        crypto
          .createHmac('sha256', decodeSigningSecret(this.signingSecret))
          .update(`${webhookId}.${timestamp}.${rawPayload}`)
          .digest('base64');

      // The legacy scheme keys on the printable secret, not the decoded bytes.
      legacySignature = crypto
        .createHmac('sha256', this.signingSecret)
        .update(`${timestamp}.${rawPayload}`)
        .digest('hex');
    }

    const start = Date.now();
    try {
      const res = await fetch(forwardTo, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Webhook-Event': eventType,
          ...(standardSignature && {
            'webhook-id': webhookId,
            'webhook-timestamp': timestamp,
            'webhook-signature': standardSignature,
          }),
          // Deprecated, still emitted so existing handlers keep working.
          'X-Webhook-Timestamp': timestamp,
          ...(legacySignature && { 'X-Webhook-Signature': legacySignature }),
          ...(this.webhookId && { 'X-Webhook-Subscription-ID': this.webhookId }),
        },
        body: rawPayload,
      });

      const duration = Date.now() - start;
      this.forwardCount++;

      const statusColor = res.ok ? chalk.green : chalk.red;
      const statusText = `${res.status} ${res.statusText || (res.ok ? 'OK' : 'Error')}`;

      if (jsonOutput) {
        this.log(JSON.stringify({ ...data, _forward: { status: res.status, duration_ms: duration } }, null, 2));
      } else {
        const time = chalk.dim(new Date().toLocaleTimeString());
        this.log(
          `${time}  ${chalk.dim(eventType.padEnd(30))} ${chalk.dim('→')} ${chalk.dim(forwardTo)}  [${statusColor(statusText)}]  ${chalk.dim(`(${duration}ms`)})`
        );
      }
    } catch (error) {
      const duration = Date.now() - start;
      const errMsg = error instanceof Error ? error.message : String(error);

      if (jsonOutput) {
        this.log(JSON.stringify({ ...data, _forward: { error: errMsg, duration_ms: duration } }, null, 2));
      } else {
        const time = chalk.dim(new Date().toLocaleTimeString());
        this.log(
          `${time}  ${chalk.dim(eventType.padEnd(30))} ${chalk.dim('→')} ${chalk.dim(forwardTo)}  [${chalk.red('FAILED')}]  ${chalk.dim(errMsg)}`
        );
      }
    }
  }

  private async createWebhook(
    webhookUrl: string,
    subscribedEvents: WebhookEventType[]
  ): Promise<void> {
    try {
      const data = await this.client!.webhookSubscriptions.create({
        target_url: webhookUrl,
        subscribed_events: subscribedEvents,
      });

      this.webhookId = data.id;
      this.signingSecret = data.signing_secret || null;
      this.log(`Webhook created: ${data.id}`);
      this.log(`Events: ${data.subscribed_events.join(', ')}`);
      if (this.signingSecret) {
        this.log(`Signing secret: ${chalk.dim(this.signingSecret)} ${chalk.dim('(this session only)')}`);
      }
    } catch (e) {
      bail(this, this.jsonMode, e);
    }
  }

  private async updateWebhookTarget(webhookUrl: string, subscribedEvents: WebhookEventType[]): Promise<void> {
    if (!this.webhookId || !this.client) return;

    try {
      await this.client.webhookSubscriptions.update(this.webhookId, {
        target_url: webhookUrl,
      });
    } catch (e) {
      if (this.shuttingDown) return;
      if (e instanceof Linq.NotFoundError) {
        this.log('The webhook subscription was removed. Creating a new one.');
        this.creating = this.createWebhook(webhookUrl, subscribedEvents);
        await this.creating;
        return;
      }
      this.log(`Warning: Failed to update webhook target: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Remove relay subscriptions that earlier sessions of this account left behind. */
  private async removeStaleSubscriptions(relayUrl: string): Promise<void> {
    if (!this.client) return;
    try {
      const { subscriptions } = await this.client.webhookSubscriptions.list();
      const stale = subscriptions.filter((s) =>
        s.id !== this.webhookId &&
        s.target_url.startsWith(`${relayUrl}/relay/`) &&
        Date.now() - Date.parse(s.updated_at) > STALE_SUBSCRIPTION_AGE);
      let removed = 0;
      for (const { id } of stale) {
        if (this.shuttingDown) break;
        await this.client.webhookSubscriptions.delete(id);
        removed++;
      }
      if (removed > 0) this.logToStderr(`Removed ${removed} old listen subscription${removed > 1 ? 's' : ''}`);
    } catch {
      // Best effort: the next session tries again.
    }
  }

  private cleanupPromise: Promise<void> | null = null;

  // A dependency sends each exit signal a second time, so every caller must wait
  // for the same cleanup instead of exiting while it is still running.
  private cleanup(): Promise<void> {
    this.cleanupPromise ??= this.doCleanup();
    return this.cleanupPromise;
  }

  private async doCleanup(): Promise<void> {
    this.shuttingDown = true;

    // Close WebSocket
    if (this.ws && this.ws.readyState !== WebSocket.CLOSED) {
      this.ws.close();
    }

    // Show session stats
    const uptime = Math.round((Date.now() - this.startedAt) / 1000);
    const mins = Math.floor(uptime / 60);
    const secs = uptime % 60;
    const stats = [`${this.eventCount} events received`];
    if (this.forwardCount > 0) {
      stats.push(`${this.forwardCount} forwarded`);
    }
    this.log(`\n${chalk.dim(`Session: ${stats.join(', ')} in ${mins}m ${secs}s`)}`);

    // Delete webhook subscription, including one that is still being created
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), CLEANUP_TIMEOUT); });
    const deleted = await Promise.race([this.deleteWebhook(), timeout]);
    clearTimeout(timer);
    if (!deleted && this.webhookId) {
      this.logToStderr(`Could not delete webhook ${this.webhookId}. Run: linq webhooks delete ${this.webhookId}`);
    }
  }

  private async deleteWebhook(): Promise<boolean> {
    try {
      await this.creating;
      if (!this.webhookId || !this.client) return true;
      await this.client.webhookSubscriptions.delete(this.webhookId);
      this.log(`Webhook ${this.webhookId} deleted`);
      return true;
    } catch {
      return false;
    }
  }
}
