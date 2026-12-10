import { describe, expect, it } from 'vitest';
import { AxionError } from '@axion402/core';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { CLAIM_TTL_MS, claimAgent, claimMessage, createAgent, deleteAgent, getAgent, listAgents, renewClaim } from './agents';
import { buildContext } from './context';
import { loadConfig } from './config';
import { openDb } from './db';

async function setup() {
  const clock = { now: 1_800_000_000_000 };
  const ctx = await buildContext(loadConfig({}), { db: openDb(':memory:'), chain: null, uniswap: null, now: () => clock.now });
  return { ctx, clock };
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return e instanceof AxionError ? e.code : `other:${String(e)}`;
  }
  return 'no error';
}

const input = { label: 'Research bot', ens_name: 'Shopper.Alice.eth', card_cap_usd: '20', daily_cap_usd: '50' };

async function signedClaim(claimCode: string, key = generatePrivateKey()) {
  const wallet = privateKeyToAccount(key);
  const signature = await wallet.signMessage({ message: claimMessage(claimCode, wallet.address) });
  return { code: claimCode, address: wallet.address, signature };
}

describe('dashboard agents', () => {
  it('creates an agent with a one-time setup code and lists it for its owner only', async () => {
    const { ctx } = await setup();
    const { agent, claim_code } = await createAgent(ctx, 'user-1', input);
    expect(claim_code).toMatch(/^ax_[0-9a-f]{32}$/);
    expect(agent).toMatchObject({ label: 'Research bot', ens_name: 'shopper.alice.eth', card_cap_usd: '20.00', daily_cap_usd: '50.00', address: null });
    expect(agent.claim_expires_at).toBe(1_800_000_000_000 + CLAIM_TTL_MS);
    expect((await listAgents(ctx, 'user-1')).map((a) => a.id)).toEqual([agent.id]);
    expect(await listAgents(ctx, 'user-2')).toEqual([]);
    expect(await code(getAgent(ctx, 'user-2', agent.id))).toBe('not_found');
  });

  it('checks the form', async () => {
    const { ctx } = await setup();
    expect(await code(createAgent(ctx, 'u', { ...input, label: '' }))).toBe('invalid_request');
    expect(await code(createAgent(ctx, 'u', { ...input, ens_name: 'not a name' }))).toBe('invalid_request');
    expect(await code(createAgent(ctx, 'u', { ...input, card_cap_usd: '-1' }))).toBe('invalid_request');
    expect(await code(createAgent(ctx, 'u', { ...input, card_cap_usd: '60' }))).toBe('invalid_request');
    await createAgent(ctx, 'u', input);
    expect(await code(createAgent(ctx, 'u', { ...input, ens_name: 'shopper.alice.eth' }))).toBe('agent_exists');
  });

  it('links the agent wallet once, with a signature from that wallet', async () => {
    const { ctx } = await setup();
    const { agent, claim_code } = await createAgent(ctx, 'user-1', input);
    const claim = await signedClaim(claim_code);

    const forged = { ...claim, address: privateKeyToAccount(generatePrivateKey()).address };
    expect(await code(claimAgent(ctx, forged))).toBe('bad_signature');

    const result = await claimAgent(ctx, claim);
    expect(result).toMatchObject({ agent: 'shopper.alice.eth', address: claim.address, card_cap_usd: '20.00' });
    const linked = await getAgent(ctx, 'user-1', agent.id);
    expect(linked.address).toBe(claim.address);
    expect(linked.claim_expires_at).toBeNull();

    expect(await code(claimAgent(ctx, claim))).toBe('not_found');
    expect(await code(renewClaim(ctx, 'user-1', agent.id))).toBe('wrong_phase');
  });

  it('refuses an expired code and accepts a renewed one', async () => {
    const { ctx, clock } = await setup();
    const { agent, claim_code } = await createAgent(ctx, 'user-1', input);
    clock.now += CLAIM_TTL_MS + 1;
    expect(await code(claimAgent(ctx, await signedClaim(claim_code)))).toBe('not_found');
    const renewed = await renewClaim(ctx, 'user-1', agent.id);
    expect(renewed.claim_code).not.toBe(claim_code);
    expect((await claimAgent(ctx, await signedClaim(renewed.claim_code))).agent).toBe('shopper.alice.eth');
  });

  it('removes an agent from the dashboard', async () => {
    const { ctx } = await setup();
    const { agent } = await createAgent(ctx, 'user-1', input);
    expect(await code(deleteAgent(ctx, 'user-2', agent.id))).toBe('not_found');
    await deleteAgent(ctx, 'user-1', agent.id);
    expect(await listAgents(ctx, 'user-1')).toEqual([]);
  });
});
