import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Config } from '@oclif/core';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

const { default: Upgrade } = await import('../../src/commands/upgrade.js');
const { default: ContactsAdd } = await import('../../src/commands/contacts/add.js');

describe('upgrade offer', () => {
  let tempDir: string;
  let originalHome: string | undefined;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'linq-test-'));
    originalHome = process.env.HOME;
    process.env.HOME = tempDir;
    await fs.mkdir(path.join(tempDir, '.linq'), { recursive: true });
    await fs.writeFile(
      path.join(tempDir, '.linq', 'config.json'),
      JSON.stringify({
        profile: 'default',
        profiles: { default: { token: 't', orgId: '1', fromPhone: '+12025551234', accountLabel: 'Shared' } },
      })
    );
    mockFetch.mockReset();
  });

  afterEach(async () => {
    process.env.HOME = originalHome;
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('--json carries the recurring price, new-number and account notes', async () => {
    const cmd = new Upgrade(['--json'], await Config.load({ root: process.cwd() }));
    const log = vi.spyOn(cmd, 'log').mockImplementation(() => {});
    await cmd.run();
    const out = JSON.parse(log.mock.calls[0][0] as string);
    expect(out.url).toBe('https://dashboard.linqapp.com/checkout');
    expect(out.plan.price).toBe('$260/month');
    expect(out.plan.billing).toMatch(/recurring purchase: \$260 is charged every month/);
    expect(out.plan.number).toMatch(/new number/);
    expect(out.plan.account).toMatch(/oldest/);
  });

  it.each([
    ['Partner has reached the maximum of 20 contacts on this shared line', true],
    ['Invalid phone number', false],
  ])('contacts add failing with "%s" offers the upgrade: %s', async (message, offered) => {
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ message }), { status: 400, headers: { 'Content-Type': 'application/json' } })
    );
    const cmd = new ContactsAdd(['+12025550000'], await Config.load({ root: process.cwd() }));
    const log = vi.spyOn(cmd, 'log').mockImplementation(() => {});
    await expect(cmd.run()).rejects.toThrow(message);
    expect(log.mock.calls.flat().join('\n').includes('linq upgrade')).toBe(offered);
  });
});
