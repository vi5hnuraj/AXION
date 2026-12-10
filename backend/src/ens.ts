import { AxionError, RECORD_KEYS, parentName, type RawRecords, type RecordField } from '@axion402/core';
import { createPublicClient, http, type Address, type PublicClient } from 'viem';
import { normalize } from 'viem/ens';
import { sepolia } from 'viem/chains';

export interface AgentSnapshot {
  /** Normalised agent name. */
  name: string;
  /** The name's ETH address record, or null if unset. */
  address: Address | null;
  records: RawRecords;
  /** Records on the parent name, which act as ceilings. Null for a second-level name. */
  parent: RawRecords | null;
  parentName: string | null;
  /** Block the records were read at. */
  blockNumber: bigint | null;
}

export interface EnsReader {
  /** Reads an agent's address and rule records fresh from ENS. Throws ens_unavailable on failure. */
  readAgent(name: string): Promise<AgentSnapshot>;
  /** Reads one text record. Null if unset. */
  readText(name: string, key: string): Promise<string | null>;
}

export function normalizeName(name: string): string {
  try {
    const n = normalize(name.trim());
    if (!n.includes('.')) throw new Error('not a dotted name');
    return n;
  } catch {
    throw new AxionError('unknown_agent', `"${name.slice(0, 80)}" is not a valid agent name`);
  }
}

const FIELDS = Object.keys(RECORD_KEYS) as RecordField[];

export class ViemEnsReader implements EnsReader {
  private readonly client: PublicClient;

  constructor(rpcUrl: string | undefined) {
    this.client = createPublicClient({
      chain: sepolia,
      transport: http(rpcUrl, { timeout: 15_000, retryCount: 1 }),
      batch: { multicall: true },
    }) as PublicClient;
  }

  async readAgent(rawName: string): Promise<AgentSnapshot> {
    const name = normalizeName(rawName);
    const parent = parentName(name);
    let cause: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const blockNumber = await this.client.getBlockNumber({ cacheTime: 0 });
        const readRecords = (n: string) =>
          Promise.all(FIELDS.map((f) => this.client.getEnsText({ name: n, key: RECORD_KEYS[f], blockNumber })));
        const [address, own, parentTexts] = await Promise.all([
          this.client.getEnsAddress({ name, blockNumber }),
          readRecords(name),
          parent ? readRecords(parent) : Promise.resolve(null),
        ]);
        const toRecords = (texts: (string | null)[]): RawRecords =>
          Object.fromEntries(FIELDS.map((f, i) => [f, texts[i] ?? null])) as RawRecords;
        return {
          name,
          address: address ?? null,
          records: toRecords(own),
          parent: parentTexts ? toRecords(parentTexts) : null,
          parentName: parent,
          blockNumber,
        };
      } catch (error) {
        cause = error;
        // An RPC replica can briefly lack a block another replica just reported.
        // Retry the whole snapshot so authorization always uses one fresh block.
        if (attempt === 2 || !(error instanceof Error) ||
            !/requested resource not found|block not found|header not found/i.test(error.message)) break;
        await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
      }
    }
    throw new AxionError('ens_unavailable', `Could not read agent rules for ${name}`, {
      details: { cause: cause instanceof Error ? cause.message.slice(0, 200) : String(cause) },
    });
  }

  async readText(rawName: string, key: string): Promise<string | null> {
    const name = normalizeName(rawName);
    try {
      return await this.client.getEnsText({ name, key });
    } catch (e) {
      throw new AxionError('ens_unavailable', `Could not read ${key} on ${name}`);
    }
  }
}
