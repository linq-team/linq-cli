import type Linq from '@linqapp/sdk';
import type { createApiClient } from './api-client.js';

export type WebhookEventType =
  Linq.WebhookSubscriptions.WebhookSubscriptionCreateParams['subscribed_events'][number];

// Asks the API rather than hardcoding, so new event types work without a CLI release.
export async function fetchWebhookEvents(
  client: ReturnType<typeof createApiClient>
): Promise<WebhookEventType[]> {
  const data = await client.webhookEvents.list();
  return data.events;
}

export function parseEventList(events: string): string[] {
  return events
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
}

export const NO_EVENTS_MESSAGE =
  'No events given. Pass a comma-separated list to --events.';

export function findInvalidEvents(
  requested: string[],
  valid: readonly string[]
): string[] {
  return requested.filter((e) => !valid.includes(e));
}

export function invalidEventsMessage(invalid: string[]): string {
  const label = invalid.length > 1 ? 'events' : 'event';
  return `Invalid ${label}: ${invalid.join(', ')}. Run \`linq webhooks events\` to see available events.`;
}
