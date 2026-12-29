import { Args, Flags } from '@oclif/core';
import { bail } from '../../lib/errors.js';
import { BaseCommand } from '../../lib/base-command.js';
import { loadConfig, requireToken } from '../../lib/config.js';
import { createApiClient } from '../../lib/api-client.js';
import { formatReaction } from '../../lib/format.js';
import type Linq from '@linqapp/sdk';

type ReactionType = Linq.MessageAddReactionParams['type'];

// Every reaction type the API has must appear here, so an SDK upgrade that adds one
// fails to compile until this command decides whether to offer it.
const REACTION_TYPE_SUPPORTED: Record<ReactionType, boolean> = {
  love: true,
  like: true,
  dislike: true,
  laugh: true,
  emphasize: true,
  question: true,
  custom: true,
  // Stickers need an emoji, URL or uploaded attachment, which this command has no flags for yet.
  sticker: false,
};

const REACTION_TYPES = (Object.keys(REACTION_TYPE_SUPPORTED) as ReactionType[]).filter(
  (t) => REACTION_TYPE_SUPPORTED[t]
);

export default class MessagesReact extends BaseCommand {
  static override description = 'Add or remove a reaction to a message';

  static override examples = [
    '<%= config.bin %> <%= command.id %> MESSAGE_ID --type love',
    '<%= config.bin %> <%= command.id %> MESSAGE_ID --type custom --emoji "party"',
    '<%= config.bin %> <%= command.id %> MESSAGE_ID --type love --operation remove',
  ];

  static override args = {
    messageId: Args.string({
      description: 'Message ID to react to (UUID)',
      required: true,
    }),
  };

  static override flags = {
    type: Flags.string({
      description: `Reaction type: ${REACTION_TYPES.join(', ')}`,
      required: true,
    }),
    emoji: Flags.string({
      description: 'Custom emoji (required when type is "custom")',
    }),
    operation: Flags.string({
      description: 'Operation to perform',
      options: ['add', 'remove'],
      default: 'add',
    }),
    'part-index': Flags.integer({
      description: 'Index of the message part to react to (default: 0)',
      default: 0,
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
    const { args, flags } = await this.parse(MessagesReact);

    // Validate reaction type
    if (!REACTION_TYPES.includes(flags.type as ReactionType)) {
      bail(this, flags.json, `Invalid reaction type: ${flags.type}. Valid types: ${REACTION_TYPES.join(', ')}`);
    }

    // Validate custom emoji is provided when type is custom
    if (flags.type === 'custom' && !flags.emoji) {
      bail(this, flags.json, '--emoji is required when using --type custom');
    }

    const config = await loadConfig(flags.profile);
    const token = requireToken(flags.token, config);
    const client = createApiClient(token);

    try {
      const data = await client.messages.addReaction(args.messageId, {
        operation: flags.operation as 'add' | 'remove',
        type: flags.type as ReactionType,
        custom_emoji: flags.type === 'custom' ? flags.emoji : undefined,
        part_index: flags['part-index'],
      });

      if (flags.json) {
        this.log(JSON.stringify(data, null, 2));
      } else {
        this.log(formatReaction(flags.operation!, flags.type, args.messageId));
      }
    } catch (e) {
      bail(this, flags.json, e);
    }
  }
}
