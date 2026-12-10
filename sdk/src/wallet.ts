import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { ensureHome, writePrivate } from './config';

// The agent wallet is a hot key that holds a small float by design: the owner's limits live
// in ENS, so a stolen key can spend at most what the caps allow.

const keyFile = (home: string) => join(home, 'wallet.json');

export function hasWallet(home: string): boolean {
  return Boolean(process.env.AXION_AGENT_KEY) || existsSync(keyFile(home));
}

/** Creates the agent wallet. Refuses to overwrite an existing one. */
export function createWallet(home: string): PrivateKeyAccount {
  if (existsSync(keyFile(home))) throw new Error(`A wallet already exists at ${keyFile(home)}`);
  ensureHome(home);
  const privateKey = generatePrivateKey();
  const account = privateKeyToAccount(privateKey);
  writePrivate(keyFile(home), JSON.stringify({ address: account.address, private_key: privateKey }, null, 2) + '\n');
  return account;
}

/** Loads the agent wallet from AXION_AGENT_KEY or <home>/wallet.json. */
export function loadWallet(home: string): PrivateKeyAccount {
  const fromEnv = process.env.AXION_AGENT_KEY;
  if (fromEnv) return privateKeyToAccount(fromEnv as Hex);
  if (!existsSync(keyFile(home))) throw new Error('No agent wallet. Run `axion init` first.');
  const { private_key } = JSON.parse(readFileSync(keyFile(home), 'utf8')) as { private_key: Hex };
  return privateKeyToAccount(private_key);
}
