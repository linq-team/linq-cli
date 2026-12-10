import type { Mock } from 'vitest';

export const CATALOG_EVENTS = [
  'message.sent',
  'message.received',
  'reaction.added',
  'chat.created',
  'poll.vote.added',
  'poll.vote.removed',
];

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// Serves GET /v3/webhook-events from CATALOG_EVENTS and every other request with `respond`.
export function mockWithEventCatalog(
  mockFetch: Mock,
  respond: (url: string, init?: RequestInit) => Response
) {
  mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/v3/webhook-events')) {
      return json(200, {
        doc_url: 'https://docs.linqapp.com/guides/webhooks/events',
        events: CATALOG_EVENTS,
      });
    }
    return respond(url, init);
  });
}

export function callsExcludingCatalog(mockFetch: Mock) {
  return mockFetch.mock.calls.filter(
    ([url]) => !String(url).endsWith('/v3/webhook-events')
  );
}
