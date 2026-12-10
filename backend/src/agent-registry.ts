import { AxionError, type RawRecords } from '@axion402/core';
import { getAddress, isAddress } from 'viem';
import type { Config } from './config';
import type { Db } from './db';
import { normalizeName, type AgentSnapshot, type EnsReader } from './ens';

/**
 * Agent rules kept in the app database instead of ENS.
 *
 * QDay Aevum has no ENS, so the agent's rules (caps, approval threshold, allowed
 * merchants) come from the row the owner created in the dashboard. The on-chain
 * caps in AevumPay are set from the same numbers at deploy time, so the two
 * layers agree: the server checks the row, the contract checks the limits.
 */
export class DbEnsReader implements EnsReader {
  constructor(
    private readonly db: Db,
    private readonly cfg: Config,
  ) {}

  async readAgent(raw: string): Promise<AgentSnapshot> {
    const name = normalizeName(raw);
    const r = await this.db.execute({
      sql: `SELECT ens_name, address, card_cap_usd, daily_cap_usd, approve_above_usd
              FROM agents WHERE lower(ens_name) = ?`,
      args: [name.toLowerCase()],
    });
    const row = r.rows[0];
    if (!row) throw new AxionError('unknown_agent', `No agent named ${name}`);

    const approver = this.cfg.AGENT_APPROVER ?? null;
    const approveAbove = row.approve_above_usd === null || row.approve_above_usd === undefined ? null : String(row.approve_above_usd);
    const records: RawRecords = {
      status: 'active',
      cardCap: row.card_cap_usd === null || row.card_cap_usd === undefined ? null : String(row.card_cap_usd),
      dailyCap: row.daily_cap_usd === null || row.daily_cap_usd === undefined ? null : String(row.daily_cap_usd),
      merchants: this.cfg.AGENT_MERCHANTS ?? null,
      // An approval threshold is useless without a wallet that can sign it.
      approveAbove: approver ? approveAbove : null,
      approver,
      hold: null,
    };
    // The wallet the agent signed its setup code with. Null until it claims the row.
    const address = row.address && isAddress(String(row.address)) ? getAddress(String(row.address)) : null;
    return { name, address, records, parent: null, parentName: null, blockNumber: null };
  }

  async readText(raw: string, key: string): Promise<string | null> {
    const snap = await this.readAgent(raw);
    const field = Object.entries({ status: 'status', cardCap: 'cardCap' }).find(([, v]) => v === key);
    return field ? (snap.records[field[0] as 'status' | 'cardCap'] ?? null) : null;
  }
}
