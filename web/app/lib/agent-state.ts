// Shared by server pages and client components, so it must not import anything server-only.

export type AgentState = 'waiting' | 'needs_rules' | 'needs_funds' | 'ready' | 'paused';

export const STATE_LABEL: Record<AgentState, string> = {
  waiting: 'Awaiting handshake',
  needs_rules: 'Needs rules',
  needs_funds: 'Awaiting deposit',
  ready: 'Active',
  paused: 'Paused',
};

export interface SetupStep {
  key: 'handshake' | 'wallet' | 'rules' | 'funded' | 'active';
  title: string;
  detail: string;
  done: boolean;
}

export interface DayPoint {
  /** MM-DD, for axis labels. */
  day: string;
  /** Start of the day, in ms. */
  ts: number;
  usd: number;
  /** Cards delivered that day. */
  cards: number;
}

/** The command an agent name's owner runs to write the agent's address and limits. */
export function ensAgentCommand(name: string, address: string | null, cardCap: string, dailyCap: string, approveAbove?: string | null): string {
  return [
    `npm run ens -- agent ${name}`,
    `--address ${address ?? '<agent wallet>'}`,
    `--card-cap ${Number(cardCap)}`,
    `--daily-cap ${Number(dailyCap)}`,
    approveAbove ? `--approve-above ${Number(approveAbove)}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** What the agent is told to run: the skill link first, then the exact setup command. */
export function setupOneLiner(code: string, origin: string, repo: string): string {
  return `Read ${origin}/skill.md and set up this Axion402 agent by running:\ngit clone ${repo} && cd AXION && npm install && npm run axion -- onboard --claim ${code} --url ${origin}`;
}
