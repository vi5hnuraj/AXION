import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AxionError, agentSetupMessage } from '@axion402/core';
import { createPublicClient, formatEther, formatUnits, getAddress, http, isAddress, parseAbi, verifyMessage, type Address, type Hex } from 'viem';
import { AEVUM_CHAIN, TOKEN_DECIMALS } from '@axion402/core';
import type { AppContext } from './context';
import { normalizeName } from './ens';

// Agents an account manages from the dashboard. The account names the agent's agent name and the limits
// it plans to write there; the agent then runs a one-time setup code, which links its own wallet to
// the row. The rules that the server enforces are still the agent rules, never this table.

export const CLAIM_TTL_MS = 30 * 60 * 1000;
const CLAIM_PREFIX = 'ax_';

type Ctx = Pick<AppContext, 'db' | 'now'>;

export interface OwnedAgent {
  id: string;
  label: string;
  ens_name: string;
  /** The agent's wallet, once it has run its setup code. */
  address: Address | null;
  card_cap_usd: string | null;
  daily_cap_usd: string | null;
  approve_above_usd: string | null;
  claimed_at: number | null;
  /** When the current setup code stops working; null once the agent has linked its wallet. */
  claim_expires_at: number | null;
  created_at: number;
}

export interface CreatedAgent {
  agent: OwnedAgent;
  /** Shown once. Only its hash is stored. */
  claim_code: string;
}

/** The message an agent signs with its new wallet to prove it holds the key behind the address. */
export const claimMessage = agentSetupMessage;

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function newCode(): string {
  return CLAIM_PREFIX + randomBytes(16).toString('hex');
}

const LABEL = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,39}$/u;
const USD = /^\d{1,6}(\.\d{1,2})?$/;

function fieldError(field: string, message: string): AxionError {
  return new AxionError('invalid_request', message, { details: { fields: { [field]: message } } });
}

function usdField(raw: unknown, field: string, required: boolean): string | null {
  const value = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
  if (!value) {
    if (required) throw fieldError(field, 'Enter an amount in USD');
    return null;
  }
  if (!USD.test(value) || Number(value) <= 0) throw fieldError(field, 'Use a positive amount like 20 or 12.50');
  return Number(value).toFixed(2);
}

function toAgent(row: Record<string, unknown>): OwnedAgent {
  const str = (v: unknown) => (v === null || v === undefined ? null : String(v));
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    id: String(row.id),
    label: String(row.label),
    ens_name: String(row.ens_name),
    address: row.address ? getAddress(String(row.address)) : null,
    card_cap_usd: str(row.card_cap_usd),
    daily_cap_usd: str(row.daily_cap_usd),
    approve_above_usd: str(row.approve_above_usd),
    claimed_at: num(row.claimed_at),
    claim_expires_at: row.claimed_at === null || row.claimed_at === undefined ? num(row.claim_expires_at) : null,
    created_at: Number(row.created_at),
  };
}

const COLUMNS = 'id, label, ens_name, address, card_cap_usd, daily_cap_usd, approve_above_usd, claim_expires_at, claimed_at, created_at';

export async function createAgent(ctx: Ctx, userId: string, raw: unknown): Promise<CreatedAgent> {
  const body = (raw ?? {}) as Record<string, unknown>;
  const label = typeof body.label === 'string' ? body.label.trim() : '';
  if (!LABEL.test(label)) throw fieldError('label', 'Use 1 to 40 letters, numbers, spaces, dots, dashes or underscores');

  const rawName = typeof body.ens_name === 'string' ? body.ens_name.trim() : '';
  if (!/^[^\s/:@]+\.[^\s/:@]+$/.test(rawName)) throw fieldError('ens_name', 'Enter an agent name such as shopper.alice.eth');
  let ensName: string;
  try {
    ensName = normalizeName(rawName);
  } catch {
    throw fieldError('ens_name', 'That is not a valid agent name');
  }

  const cardCap = usdField(body.card_cap_usd, 'card_cap_usd', true);
  const dailyCap = usdField(body.daily_cap_usd, 'daily_cap_usd', true);
  const approveAbove = usdField(body.approve_above_usd, 'approve_above_usd', false);
  if (Number(cardCap) > Number(dailyCap)) throw fieldError('card_cap_usd', 'The per-card limit cannot be above the daily limit');

  const taken = await ctx.db.execute({ sql: 'SELECT id FROM agents WHERE user_id = ? AND ens_name = ?', args: [userId, ensName] });
  if (taken.rows[0]) {
    throw new AxionError('agent_exists', 'You already have an agent with that agent name', {
      details: { fields: { ens_name: 'You already have an agent with that agent name' } },
    });
  }

  const code = newCode();
  const now = ctx.now();
  const id = randomUUID();
  await ctx.db.execute({
    sql: `INSERT INTO agents (id, user_id, label, ens_name, card_cap_usd, daily_cap_usd, approve_above_usd, claim_hash, claim_expires_at, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [id, userId, label, ensName, cardCap, dailyCap, approveAbove, sha256(code), now + CLAIM_TTL_MS, now],
  });
  return { agent: await getAgent(ctx, userId, id), claim_code: code };
}

export async function listAgents(ctx: Ctx, userId: string): Promise<OwnedAgent[]> {
  const r = await ctx.db.execute({
    sql: `SELECT ${COLUMNS} FROM agents WHERE user_id = ? ORDER BY created_at DESC`,
    args: [userId],
  });
  return r.rows.map(toAgent);
}

export async function getAgent(ctx: Ctx, userId: string, id: string): Promise<OwnedAgent> {
  const r = await ctx.db.execute({ sql: `SELECT ${COLUMNS} FROM agents WHERE user_id = ? AND id = ?`, args: [userId, id] });
  const row = r.rows[0];
  if (!row) throw new AxionError('not_found', 'No such agent');
  return toAgent(row);
}

/** A fresh setup code for an agent that has not linked its wallet yet. The old code stops working. */
export async function renewClaim(ctx: Ctx, userId: string, id: string): Promise<CreatedAgent> {
  const agent = await getAgent(ctx, userId, id);
  if (agent.claimed_at !== null) throw new AxionError('wrong_phase', 'This agent has already linked its wallet');
  const code = newCode();
  await ctx.db.execute({
    sql: 'UPDATE agents SET claim_hash = ?, claim_expires_at = ? WHERE user_id = ? AND id = ?',
    args: [sha256(code), ctx.now() + CLAIM_TTL_MS, userId, id],
  });
  return { agent: await getAgent(ctx, userId, id), claim_code: code };
}

export async function deleteAgent(ctx: Ctx, userId: string, id: string): Promise<void> {
  const r = await ctx.db.execute({ sql: 'DELETE FROM agents WHERE user_id = ? AND id = ?', args: [userId, id] });
  if (r.rowsAffected === 0) throw new AxionError('not_found', 'No such agent');
}

export interface ClaimResult {
  agent: string;
  label: string;
  address: Address;
  card_cap_usd: string | null;
  daily_cap_usd: string | null;
  approve_above_usd: string | null;
}

/**
 * The agent's side of setup: it sends the code with its wallet address and a signature by that wallet.
 * A code works once, before it expires.
 */
export async function claimAgent(ctx: Ctx, raw: unknown): Promise<ClaimResult> {
  const body = (raw ?? {}) as Record<string, unknown>;
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  const address = typeof body.address === 'string' ? body.address.trim() : '';
  const signature = typeof body.signature === 'string' ? body.signature.trim() : '';
  if (!code.startsWith(CLAIM_PREFIX) || code.length > 80) throw new AxionError('invalid_request', 'Send the setup code from the dashboard');
  if (!isAddress(address)) throw new AxionError('invalid_request', 'Send the agent wallet address');
  if (!/^0x[0-9a-fA-F]+$/.test(signature)) throw new AxionError('invalid_request', 'Send a signature by the agent wallet');

  const valid = await verifyMessage({ address: getAddress(address), message: claimMessage(code, address), signature: signature as Hex }).catch(() => false);
  if (!valid) throw new AxionError('bad_signature', 'The signature does not match the wallet address');

  const now = ctx.now();
  const r = await ctx.db.execute({
    sql: 'UPDATE agents SET address = ?, claimed_at = ?, claim_hash = NULL, claim_expires_at = NULL WHERE claim_hash = ? AND claimed_at IS NULL AND claim_expires_at > ?',
    args: [getAddress(address), now, sha256(code), now],
  });
  if (r.rowsAffected === 0) throw new AxionError('not_found', 'This setup code is unknown, already used or expired. Make a new one in the dashboard.');
  const found = await ctx.db.execute({
    sql: 'SELECT ens_name, label, card_cap_usd, daily_cap_usd, approve_above_usd FROM agents WHERE address = ? AND claimed_at = ?',
    args: [getAddress(address), now],
  });
  const row = found.rows[0]!;
  return {
    agent: String(row.ens_name),
    label: String(row.label),
    address: getAddress(address),
    card_cap_usd: row.card_cap_usd === null ? null : String(row.card_cap_usd),
    daily_cap_usd: row.daily_cap_usd === null ? null : String(row.daily_cap_usd),
    approve_above_usd: row.approve_above_usd === null ? null : String(row.approve_above_usd),
  };
}

export interface WalletBalances {
  eth: string;
  usdc: string;
}

const ERC20 = parseAbi(['function balanceOf(address) view returns (uint256)']);

/** tQDAY (gas) and tUSD8 held by an agent wallet on Aevum. Null when the chain cannot be read. */
export async function walletBalances(cfg: AppContext['cfg'], address: Address): Promise<WalletBalances | null> {
  if (!cfg.AEVUM_RPC_URL) return null;
  try {
    const client = createPublicClient({ chain: AEVUM_CHAIN, transport: http(cfg.AEVUM_RPC_URL) });
    const [eth, usdc] = await Promise.all([
      client.getBalance({ address }),
      client.readContract({ address: cfg.USDC_ADDRESS, abi: ERC20, functionName: 'balanceOf', args: [address] }),
    ]);
    return { eth: formatEther(eth), usdc: formatUnits(usdc, TOKEN_DECIMALS) };
  } catch {
    return null;
  }
}
