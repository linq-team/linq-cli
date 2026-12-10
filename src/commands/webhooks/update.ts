import { Args, Flags } from '@oclif/core';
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

export default class WebhooksUpdate extends BaseCommand {
  static override description = 'Update a webhook subscription';

  static override examples = [
    '<%= config.bin %> <%= command.id %> SUBSCRIPTION_ID --url https://new-url.com/webhook',
    '<%= config.bin %> <%= command.id %> SUBSCRIPTION_ID --events message.received,message.sent',
    '<%= config.bin %> <%= command.id %> SUBSCRIPTION_ID --deactivate',
  ];

  static override args = {
    subscriptionId: Args.string({
      description: 'Webhook subscription ID (UUID)',
      required: true,
    }),
  };

  static override flags = {
    url: Flags.string({
      description: 'New target URL for webhook events',
    }),
    events: Flags.string({
      description: 'Comma-separated list of events',
    }),
    activate: Flags.boolean({
      description: 'Activate the webhook subscription',
      exclusive: ['deactivate'],
    }),
    deactivate: Flags.boolean({
      description: 'Deactivate the webhook subscription',
      exclusive: ['activate'],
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
    const { args, flags } = await this.parse(WebhooksUpdate);

    if (!flags.url && !flags.events && !flags.activate && !flags.deactivate) {
      bail(this, flags.json, 'At least one of --url, --events, --activate, or --deactivate is required');
    }
    if (flags.events !== undefined && parseEventList(flags.events).length === 0) {
      bail(this, flags.json, NO_EVENTS_MESSAGE);
    }

    // Determine is_active value
    let isActive: boolean | undefined;
    if (flags.activate) {
      isActive = true;
    } else if (flags.deactivate) {
      isActive = false;
    }

    const config = await loadConfig(flags.profile);
    const token = requireToken(flags.token, config);
    const client = createApiClient(token);

    let subscribedEvents: WebhookEventType[] | undefined;
    if (flags.events) {
      let validEvents: WebhookEventType[];
      try {
        validEvents = await fetchWebhookEvents(client);
      } catch (e) {
        bail(this, flags.json, e);
      }
      const eventList = parseEventList(flags.events);
      const invalid = findInvalidEvents(eventList, validEvents);
      if (invalid.length > 0) {
        bail(this, flags.json, invalidEventsMessage(invalid));
      }
      subscribedEvents = eventList as WebhookEventType[];
    }

    try {
      const data = await client.webhookSubscriptions.update(args.subscriptionId, {
        target_url: flags.url,
        subscribed_events: subscribedEvents,
        is_active: isActive,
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
