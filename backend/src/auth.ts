import { AxionError, HEADERS, SIGNATURE_WINDOW_MS, requestMessage } from '@axion402/core';
import { verifyMessage, type Hex } from 'viem';
import type { Db } from './db';
import { normalizeName, type AgentSnapshot, type EnsReader } from './ens';

export interface AuthDeps {
  db: Db;
  ens: EnsReader;
  service: string;
  now?: () => number;
}

/**
 * Checks a signed agent request: the agent name in the header must resolve to the address
 * that signed method, path, timestamp, idempotency key and body hash. Each signature is
 * accepted once. Returns the agent's ENS snapshot read for this request.
 */
export async function authenticateAgent(req: Request, rawBody: string, deps: AuthDeps): Promise<AgentSnapshot> {
  const now = (deps.now ?? Date.now)();
  const agentHeader = req.headers.get(HEADERS.agent);
  const tsHeader = req.headers.get(HEADERS.timestamp);
  const signature = req.headers.get(HEADERS.signature);
  if (!agentHeader || !tsHeader || !signature || !/^0x[0-9a-fA-F]{130}$/.test(signature)) {
    throw new AxionError('bad_signature', `Send ${HEADERS.agent}, ${HEADERS.timestamp} and ${HEADERS.signature} headers`);
  }
  const timestamp = Number(tsHeader);
  if (!Number.isSafeInteger(timestamp) || Math.abs(now - timestamp) > SIGNATURE_WINDOW_MS) {
    throw new AxionError('stale_signature', 'Request timestamp is outside the allowed window', {
      details: { server_time: now },
    });
  }
  const name = normalizeName(agentHeader);
  const url = new URL(req.url);
  const message = requestMessage({
    service: deps.service,
    agent: name,
    method: req.method,
    path: url.pathname + url.search,
    timestamp,
    idempotencyKey: req.headers.get(HEADERS.idempotency),
    body: rawBody,
  });

  const snapshot = await deps.ens.readAgent(name);
  if (!snapshot.address) {
    throw new AxionError('unknown_agent', `${name} has no address record in ENS`);
  }
  const ok = await verifyMessage({ address: snapshot.address, message, signature: signature as Hex }).catch(() => false);
  if (!ok) {
    throw new AxionError('bad_signature', `Signature does not match the address ${name} resolves to`);
  }

  const used = await deps.db.execute({
    sql: 'INSERT INTO used_signatures (signature, created_at) VALUES (?, ?) ON CONFLICT(signature) DO NOTHING',
    args: [signature.toLowerCase(), now],
  });
  if (used.rowsAffected === 0) {
    throw new AxionError('replayed_signature', 'This request signature was already used');
  }
  return snapshot;
}

export async function pruneSignatures(db: Db, now = Date.now()): Promise<void> {
  await db.execute({ sql: 'DELETE FROM used_signatures WHERE created_at < ?', args: [now - 2 * SIGNATURE_WINDOW_MS] });
}
