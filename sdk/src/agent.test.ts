import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { openAgent, readServiceHealth } from './agent';
import { readConfig } from './config';
import { createWallet } from './wallet';

const ESCROW = '0xE6e59423B61dEF6a76eB17838B28B0016298d94A';
const API = 'https://axion.test';

function home(config: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'axion-agent-'));
  createWallet(dir);
  writeFileSync(join(dir, 'config.json'), JSON.stringify(config));
  return dir;
}

const health = (body: unknown, ok = true) => vi.fn(async () => new Response(JSON.stringify(body), { status: ok ? 200 : 500 })) as unknown as typeof fetch;

describe('agent config defaults', () => {
  it('points at QDay Aevum and its service name, not at Sepolia ENS', () => {
    const cfg = readConfig(home({}));
    expect(cfg.chain_id).toBe(44005);
    expect(cfg.service).toBe('aevumpay.eth');
  });
});

describe('openAgent', () => {
  it('takes the signing name, chain and escrow from the service /v1/health', async () => {
    const f = health({ ok: true, service: 'aevumpay.eth', chain_id: 44005, escrow: ESCROW });
    const agent = await openAgent({ home: home({ agent: 'shopper.aevumpay.eth', api_url: API, service: 'other.eth' }), fetch: f });
    expect(agent.escrow).toBe(ESCROW);
    expect(agent.payer.chainId).toBe(44005);
    expect(agent.client.service).toBe('aevumpay.eth');
    expect(f).toHaveBeenCalledWith(`${API}/v1/health`, expect.anything());
  });

  it('lets an escrow set in config.json win over the one the service reports', async () => {
    const mine = '0x0000000000000000000000000000000000000002';
    const agent = await openAgent({
      home: home({ agent: 'a.aevumpay.eth', api_url: API, escrow: mine }),
      fetch: health({ service: 'aevumpay.eth', chain_id: 44005, escrow: ESCROW }),
    });
    expect(agent.escrow).toBe(mine);
  });

  it('follows the chain the service runs on, for a local node', async () => {
    const agent = await openAgent({
      home: home({ agent: 'a.aevumpay.eth', api_url: API }),
      fetch: health({ service: 'local.test', chain_id: 31337, escrow: ESCROW }),
    });
    expect(agent.payer.chainId).toBe(31337);
  });

  it('asks for onboarding when there is no agent or API URL', async () => {
    await expect(openAgent({ home: home({}) })).rejects.toThrow(/axion onboard/);
    await expect(openAgent({ home: home({ agent: 'a.aevumpay.eth' }) })).rejects.toThrow(/No API URL/);
  });

  it('explains a service with no escrow, and one it cannot reach', async () => {
    const cfg = { agent: 'a.aevumpay.eth', api_url: API };
    await expect(openAgent({ home: home(cfg), fetch: health({ service: 'aevumpay.eth', chain_id: null, escrow: null }) })).rejects.toThrow(/reports no escrow/);
    const down = vi.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    await expect(openAgent({ home: home(cfg), fetch: down })).rejects.toThrow(/Could not reach/);
  });
});

describe('readServiceHealth', () => {
  it('returns null on a failed status', async () => {
    expect(await readServiceHealth(API, health({}, false))).toBeNull();
  });
});
