import chalk from 'chalk';

export const UPGRADE_URL = 'https://dashboard.linqapp.com/checkout';

// What a free account gets by upgrading. Also returned by
// `linq upgrade --json`, so an AI agent sees the same terms.
export const BUSINESS_PLAN = {
  name: 'Business',
  price: '$260/month',
  includes: 'your own dedicated number, more than 20 contacts, group chats, and you can text contacts first',
  billing: 'This is a recurring purchase: $260 is charged every month until you cancel. Payments are non-refundable.',
  number: 'You get a new number. Your Shared line number cannot be moved over, so have your contacts text the new one.',
  numberGuide: 'https://docs.linqapp.com/channel/imessage/guides/resources/faq/',
  account: 'The upgrade applies to the account under the email you sign in with. If that email has more than one Linq account, it applies to the oldest.',
} as const;

export function upgradeSummary(): string[] {
  return [
    `  ${chalk.bold(`${BUSINESS_PLAN.name}, ${BUSINESS_PLAN.price}`)}: ${BUSINESS_PLAN.includes}.`,
    `  ${BUSINESS_PLAN.billing}`,
    `  ${BUSINESS_PLAN.number}`,
    `  ${chalk.dim(`Moving contacts to a new number: ${BUSINESS_PLAN.numberGuide}`)}`,
    `  ${BUSINESS_PLAN.account}`,
  ];
}
