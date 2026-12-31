import { Args, Flags } from '@oclif/core';
import chalk from 'chalk';
import { BaseCommand } from '../../lib/base-command.js';
import { loadConfig, requireToken, requireSharedLine } from '../../lib/config.js';
import { BACKEND_URL } from '../../lib/api-client.js';
import { addBreadcrumb } from '../../lib/telemetry.js';
import { bail, throwHttpError } from '../../lib/errors.js';
import { upgradeSummary } from '../../lib/upgrade.js';

export default class ContactsAdd extends BaseCommand {
  static override description = 'Add a contact to your Shared line';

  static override examples = [
    '<%= config.bin %> <%= command.id %> +12025551234',
  ];

  static override args = {
    phone: Args.string({ description: 'Contact phone number (E.164 format)', required: true }),
  };

  static override flags = {
    profile: Flags.string({ char: 'p', description: 'Config profile to use', hidden: true }),
    token: Flags.string({ char: 't', description: 'API token', hidden: true }),
    json: Flags.boolean({ description: 'Output as JSON', default: false }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ContactsAdd);
    const config = await loadConfig(flags.profile);
    const token = requireToken(flags.token, config);

    requireSharedLine(config);

    const orgId = config.orgId;
    if (!orgId) {
      bail(this, flags.json, 'Not logged in. Run `linq signup` or `linq login`.');
    }

    try {
      const res = await fetch(`${BACKEND_URL}/cli/contacts/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ orgId, contactPhone: args.phone }),
      });

      if (!res.ok) await throwHttpError(res);

      const data = await res.json() as { contactPhone: string };
      addBreadcrumb('Contact added');

      const linqNumber = config.fromPhone;
      const shareLink = linqNumber
        ? `https://linqapp.com/s/text/${encodeURIComponent(linqNumber)}?from=${encodeURIComponent(data.contactPhone)}&msg=${encodeURIComponent('hi from linq')}`
        : null;

      if (flags.json) {
        this.log(JSON.stringify({
          contactPhone: data.contactPhone,
          linqNumber: linqNumber ?? null,
          shareLink,
        }, null, 2));
        return;
      }

      this.log(chalk.green(`\n  ✓ Contact ${data.contactPhone} added.\n`));
      this.log(chalk.yellow('  Inbound-first: this contact must text your Linq Number before you can text them.\n'));
      if (linqNumber) {
        this.log(`  Text your Linq Number (${chalk.cyan(linqNumber)}) from ${chalk.cyan(data.contactPhone)} to start the conversation.\n`);
      }
      if (shareLink) {
        this.log(`  Or share this link — they tap it and send a text to talk to your Shared line (QR fallback on desktop):`);
        this.log(`    ${chalk.cyan(shareLink)}\n`);
      }
    } catch (e) {
      // Only the plan limit, not a bad number or an expired token.
      const message = (e as { message?: string } | null)?.message ?? '';
      if (!flags.json && /max(imum)?\b.*contacts|contact limit/i.test(message)) {
        this.log(`\n  Your Shared line is full. Run ${chalk.cyan('linq upgrade')} for more contacts.`);
        for (const line of upgradeSummary()) this.log(line);
        this.log('');
      }
      bail(this, flags.json, e);
    }
  }
}
