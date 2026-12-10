import { getAddress, sha256, stringToBytes, type Hex } from 'viem';
import { PROTOCOL, PROTOCOL_VERSION } from './constants';

export interface RequestToSign {
  /** The service's ENS name, so a signature for one deployment cannot be replayed at another. */
  service: string;
  /** The agent's normalised ENS name. */
  agent: string;
  method: string;
  /** Path plus query string, for example "/v1/orders/0xabc". */
  path: string;
  /** Milliseconds since the Unix epoch. */
  timestamp: number;
  idempotencyKey?: string | null;
  /** The exact request body sent, or "" for none. */
  body: string;
}

/**
 * What a new agent signs with its own wallet when it runs the setup code from the dashboard, so the
 * server knows the agent holds the key behind the address it reports.
 */
export function agentSetupMessage(code: string, address: string): string {
  return `${PROTOCOL} agent setup\nCode: ${code}\nWallet: ${getAddress(address)}`;
}

export function bodyHash(body: string): Hex {
  return sha256(stringToBytes(body));
}

/** The text an agent signs (EIP-191 personal_sign) for one API request. */
export function requestMessage(r: RequestToSign): string {
  return [
    `${PROTOCOL} request ${PROTOCOL_VERSION}`,
    `service: ${r.service}`,
    `agent: ${r.agent}`,
    `method: ${r.method.toUpperCase()}`,
    `path: ${r.path}`,
    `timestamp: ${r.timestamp}`,
    `idempotency-key: ${r.idempotencyKey ?? '-'}`,
    `body-sha256: ${bodyHash(r.body)}`,
  ].join('\n');
}

export type ApprovalDecision = 'approve' | 'reject';

export interface ApprovalToSign {
  service: string;
  orderId: Hex;
  decision: ApprovalDecision;
  timestamp: number;
}

/** The text the address in axion.approver signs to approve or reject a parked order. */
export function approvalMessage(a: ApprovalToSign): string {
  return [
    `${PROTOCOL} approval ${PROTOCOL_VERSION}`,
    `service: ${a.service}`,
    `order: ${a.orderId.toLowerCase()}`,
    `decision: ${a.decision}`,
    `timestamp: ${a.timestamp}`,
  ].join('\n');
}
