import chalk from 'chalk';

export const UPGRADE_URL = 'https://dashboard.linqapp.com/checkout';

// What a free account gets by upgrading. Also returned by
// `linq upgrade --json`, so an AI agent can show its owner the terms.
export const BUSINESS_PLAN = {
  name: 'Business',
  price: '$260/month',
  includes: 'your own dedicated number, room for more than 20 contacts, and you can text contacts first',
  terms: 'Renews monthly until canceled. Payments are non-refundable. You get a new number; your Shared line number does not carry over.',
} as const;

export const AGENT_PURCHASE_NOTE =
  "AI agents: show the account owner the price and terms, and get a clear yes from them before paying.";

export function upgradeSummary(): string[] {
  return [
    `  ${chalk.bold(`${BUSINESS_PLAN.name}, ${BUSINESS_PLAN.price}`)}: ${BUSINESS_PLAN.includes}.`,
    `  ${BUSINESS_PLAN.terms}`,
    `  ${chalk.dim(AGENT_PURCHASE_NOTE)}`,
  ];
}
