import { getAddress, isAddress, type Address } from 'viem';
import { tryParseUsd } from './money';

/** Text records on an agent's ENS name. The owner writes them; the agent cannot. */
export const RECORD_KEYS = {
  status: 'axion.status',
  cardCap: 'axion.card-cap',
  dailyCap: 'axion.daily-cap',
  merchants: 'axion.merchants',
  approveAbove: 'axion.approve-above',
  approver: 'axion.approver',
  hold: 'axion.hold',
} as const;

/** Text records on the service's own ENS name, used by the SDK to find the service. */
export const SERVICE_RECORD_KEYS = {
  api: 'axion.api',
  escrow: 'axion.escrow',
} as const;

export type RecordField = keyof typeof RECORD_KEYS;
export type RawRecords = Partial<Record<RecordField, string | null>>;

export const AGENT_STATUSES = ['active', 'paused'] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];

export interface AgentRules {
  status: AgentStatus;
  cardCapCents: number;
  dailyCapCents: number;
  merchantHosts: string[] | null;
  approveAboveCents: number | null;
  approver: Address | null;
  hold: string | null;
}

/** Limits a parent name places on every agent under it. Any field may be absent. */
export interface CeilingRules {
  status: AgentStatus | null;
  cardCapCents: number | null;
  dailyCapCents: number | null;
  merchantHosts: string[] | null;
  hold: string | null;
}

export type ParseResult<T> =
  | { ok: true; rules: T }
  | { ok: false; rule: 'policy_missing' | 'policy_corrupt'; reason: string };

const present = (v: string | null | undefined): v is string => typeof v === 'string' && v.trim() !== '';

function parseStatus(v: string): AgentStatus | null {
  const s = v.trim().toLowerCase();
  return (AGENT_STATUSES as readonly string[]).includes(s) ? (s as AgentStatus) : null;
}

/** Parse comma-separated hosts using the same host representation as SDK checkout. */
export function parseMerchantHosts(value: string): string[] | null {
  const hosts = new Set<string>();
  for (const entry of value.split(',')) {
    const host = entry.trim().toLowerCase();
    if (host.length > 253 || !/^[a-z0-9.:[\]-]+$/.test(host)) return null;
    try {
      const url = new URL(`https://${host}`);
      if (url.host !== host || url.hostname.endsWith('.')) return null;
    } catch {
      return null;
    }
    hosts.add(host);
  }
  return [...hosts];
}

/** Turns an agent's raw text records into rules. Missing or unreadable values refuse. */
export function parseAgentRules(raw: RawRecords): ParseResult<AgentRules> {
  for (const field of ['status', 'cardCap', 'dailyCap'] as const) {
    if (!present(raw[field])) {
      return { ok: false, rule: 'policy_missing', reason: `ENS record ${RECORD_KEYS[field]} is not set` };
    }
  }
  const status = parseStatus(raw.status!);
  if (!status) return corrupt('status', raw.status!);
  const cardCapCents = tryParseUsd(raw.cardCap!.trim());
  if (cardCapCents === null) return corrupt('cardCap', raw.cardCap!);
  const dailyCapCents = tryParseUsd(raw.dailyCap!.trim());
  if (dailyCapCents === null) return corrupt('dailyCap', raw.dailyCap!);

  const merchantRecord = raw.merchants?.trim();
  const merchantHosts = merchantRecord ? parseMerchantHosts(merchantRecord) : null;
  if (merchantRecord && merchantHosts === null) return corrupt('merchants', merchantRecord);

  let approveAboveCents: number | null = null;
  if (present(raw.approveAbove)) {
    approveAboveCents = tryParseUsd(raw.approveAbove.trim());
    if (approveAboveCents === null) return corrupt('approveAbove', raw.approveAbove);
  }

  let approver: Address | null = null;
  if (present(raw.approver)) {
    if (!isAddress(raw.approver.trim(), { strict: false })) return corrupt('approver', raw.approver);
    approver = getAddress(raw.approver.trim());
  }
  if (approveAboveCents !== null && approver === null) {
    return {
      ok: false,
      rule: 'policy_missing',
      reason: `${RECORD_KEYS.approveAbove} is set but ${RECORD_KEYS.approver} is not, so nobody could approve`,
    };
  }

  return {
    ok: true,
    rules: {
      status,
      cardCapCents,
      dailyCapCents,
      merchantHosts,
      approveAboveCents,
      approver,
      hold: present(raw.hold) ? raw.hold.trim() : null,
    },
  };
}

/** Turns a parent name's records into ceilings. A parent with no records sets no ceiling. */
export function parseCeilingRules(raw: RawRecords | null): ParseResult<CeilingRules | null> {
  if (!raw) return { ok: true, rules: null };
  const anySet = (['status', 'cardCap', 'dailyCap', 'merchants', 'hold'] as const).some((field) => present(raw[field]));
  if (!anySet) return { ok: true, rules: null };

  let status: AgentStatus | null = null;
  if (present(raw.status)) {
    status = parseStatus(raw.status);
    if (!status) return corrupt('status', raw.status, 'parent ');
  }
  let cardCapCents: number | null = null;
  if (present(raw.cardCap)) {
    cardCapCents = tryParseUsd(raw.cardCap.trim());
    if (cardCapCents === null) return corrupt('cardCap', raw.cardCap, 'parent ');
  }
  let dailyCapCents: number | null = null;
  if (present(raw.dailyCap)) {
    dailyCapCents = tryParseUsd(raw.dailyCap.trim());
    if (dailyCapCents === null) return corrupt('dailyCap', raw.dailyCap, 'parent ');
  }
  const merchantRecord = raw.merchants?.trim();
  const merchantHosts = merchantRecord ? parseMerchantHosts(merchantRecord) : null;
  if (merchantRecord && merchantHosts === null) return corrupt('merchants', merchantRecord, 'parent ');
  return {
    ok: true,
    rules: { status, cardCapCents, dailyCapCents, merchantHosts, hold: present(raw.hold) ? raw.hold.trim() : null },
  };
}

function corrupt(field: RecordField, value: string, prefix = ''): { ok: false; rule: 'policy_corrupt'; reason: string } {
  return {
    ok: false,
    rule: 'policy_corrupt',
    reason: `${prefix}ENS record ${RECORD_KEYS[field]} has an unreadable value "${value.slice(0, 40)}"`,
  };
}

/** Parent of an ENS name: "shopper.alice.eth" -> "alice.eth". Returns null for a top-level name. */
export function parentName(name: string): string | null {
  const i = name.indexOf('.');
  if (i < 0) return null;
  const parent = name.slice(i + 1);
  return parent.includes('.') ? parent : null;
}
