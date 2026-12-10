import { Flags } from '@oclif/core';
import { bail } from '../../lib/errors.js';
import { BaseCommand } from '../../lib/base-command.js';
import { loadConfig, requireToken } from '../../lib/config.js';
import { createApiClient } from '../../lib/api-client.js';
import { formatWebhookDetail } from '../../lib/format.js';
import {
  fetchWebhookEvents,
  findInvalidEvents,
  invalidEventsMessage,
  NO_EVENTS_MESSAGE,
  parseEventList,
  type WebhookEventType,
} from '../../lib/webhook-events.js';

export default class WebhooksCreate extends BaseCommand {
  static override description = 'Create a new webhook subscription';

  static override examples = [
    '<%= config.bin %> <%= command.id %> --url https://example.com/webhook --events message.received,message.sent',
    '<%= config.bin %> <%= command.id %> --url https://example.com/webhook --all-events',
  ];

  static override flags = {
    url: Flags.string({
      description: 'Target URL for webhook events (must be HTTPS)',
      required: true,
    }),
    events: Flags.string({
      description: `Comma-separated list of events to subscribe to`,
    }),
    'all-events': Flags.boolean({
      description: 'Subscribe to all event types',
      default: false,
    }),
    json: Flags.boolean({
      description: 'Output as JSON',
      default: false,
    }),
    profile: Flags.string({
      char: 'p',
      description: 'Config profile to use',
    }),
    token: Flags.string({
      char: 't',
      description: 'API token (overrides stored token)',
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(WebhooksCreate);

    if (!flags['all-events'] && !flags.events) {
      bail(this, flags.json, 'Either --events or --all-events is required');
    }
    if (!flags['all-events'] && parseEventList(flags.events!).length === 0) {
      bail(this, flags.json, NO_EVENTS_MESSAGE);
    }

    const config = await loadConfig(flags.profile);
    const token = requireToken(flags.token, config);
    const client = createApiClient(token);

    let validEvents: WebhookEventType[];
    try {
      validEvents = await fetchWebhookEvents(client);
    } catch (e) {
      bail(this, flags.json, e);
    }

    let subscribedEvents: WebhookEventType[];
    if (flags['all-events']) {
      subscribedEvents = [...validEvents];
    } else {
      const eventList = parseEventList(flags.events!);
      const invalid = findInvalidEvents(eventList, validEvents);
      if (invalid.length > 0) {
        bail(this, flags.json, invalidEventsMessage(invalid));
      }
      subscribedEvents = eventList as WebhookEventType[];
    }

    try {
      const data = await client.webhookSubscriptions.create({
        target_url: flags.url,
        subscribed_events: subscribedEvents,
      });

      if (flags.json) {
        this.log(JSON.stringify(data, null, 2));
      } else {
        this.log(formatWebhookDetail(data));
      }
    } catch (e) {
      bail(this, flags.json, e);
    }
  }
}
