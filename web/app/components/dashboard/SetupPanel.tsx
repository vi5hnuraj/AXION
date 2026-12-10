'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import CopyButton from '@/app/components/dashboard/CopyButton';
import Icon from '@/app/components/dashboard/Icon';
import { ensAgentCommand, setupOneLiner, type AgentState, type SetupStep } from '@/app/lib/agent-state';
import { ENS_APP_URL, REPO_URL } from '@/app/lib/format';

interface StatusResponse {
  state: AgentState;
  steps: SetupStep[];
  agent: { address: string | null; claim_expires_at: number | null; card_cap_usd: string | null; daily_cap_usd: string | null; approve_above_usd: string | null };
  balances: { eth: string; usdc: string } | null;
  error?: { message?: string };
}

export interface SetupPanelProps {
  agentId: string;
  ensName: string;
  /** The setup code, when this browser just created it. It is never shown again after. */
  code?: string | null;
  /** Refresh the page around the panel when the agent changes state. */
  refreshOnChange?: boolean;
  /** Show the agent wallet box. Off where the page already has its own wallet card. */
  showWallet?: boolean;
}

function minutesLeft(expiresAt: number | null): number | null {
  return expiresAt === null ? null : Math.ceil((expiresAt - Date.now()) / 60_000);
}

/** Live setup progress for one agent: the one-liner to give it, then each step ticking off by itself. */
export default function SetupPanel({ agentId, ensName, code: initialCode = null, refreshOnChange = false, showWallet = true }: SetupPanelProps) {
  const router = useRouter();
  const [code, setCode] = useState<string | null>(initialCode);
  const [origin, setOrigin] = useState('');
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renewing, setRenewing] = useState(false);
  const lastState = useRef<AgentState | null>(null);

  useEffect(() => setOrigin(window.location.origin), []);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/agents/${agentId}`, { cache: 'no-store' });
      const body = (await res.json()) as StatusResponse;
      if (!res.ok) throw new Error(body.error?.message ?? 'Could not load the agent');
      if (refreshOnChange && lastState.current && lastState.current !== body.state) router.refresh();
      lastState.current = body.state;
      setStatus(body);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the agent');
    }
  }, [agentId, refreshOnChange, router]);

  useEffect(() => {
    void load();
    const id = setInterval(load, status?.state === 'ready' ? 20_000 : 3_000);
    return () => clearInterval(id);
  }, [load, status?.state]);

  async function renew() {
    setRenewing(true);
    try {
      const res = await fetch(`/api/agents/${agentId}/code`, { method: 'POST' });
      const body = (await res.json()) as { claim_code?: string; error?: { message?: string } };
      if (!res.ok || !body.claim_code) throw new Error(body.error?.message ?? 'Could not make a new code');
      setCode(body.claim_code);
      void load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not make a new code');
    } finally {
      setRenewing(false);
    }
  }

  const agent = status?.agent;
  const connected = Boolean(agent?.address);
  const current = status ? status.steps.findIndex((s) => !s.done) : -1;
  const left = minutesLeft(agent?.claim_expires_at ?? null);
  const expired = !connected && left !== null && left <= 0;
  const command = code && origin ? setupOneLiner(code, origin, REPO_URL) : null;
  const rulesDone = status?.steps.find((s) => s.key === 'rules')?.done ?? false;
  const ensCommand = agent ? ensAgentCommand(ensName, agent.address, agent.card_cap_usd ?? '20', agent.daily_cap_usd ?? '50', agent.approve_above_usd) : '';
  const heading = status?.state === 'ready' ? 'Active — buying within its limits' : status?.state === 'paused' ? 'Paused' : 'Live setup progress';

  return (
    <div className="space-y-5">
      {!connected && (
        <div>
          <p className="text-[13px] leading-relaxed text-[#4e4868]">
            Send this one-liner to your agent (Claude Code, or any agent with a terminal). The setup code works once and expires 30 minutes after it is made.
          </p>
          {command && !expired ? (
            <div className="d-code relative mt-3 p-3.5 pr-20">
              <pre className="whitespace-pre-wrap font-mono [overflow-wrap:anywhere] text-[12.5px] leading-relaxed text-[#1b1535]">{command}</pre>
              <div className="absolute right-2.5 top-2.5">
                <CopyButton value={command} />
              </div>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-[#e1dbf0] p-3.5">
              <p className="text-[12.5px] text-[#6a6483]">{expired ? 'This setup code has expired.' : 'The setup code is only shown once, when it is made.'}</p>
              <button type="button" className="d-btn-ghost" onClick={renew} disabled={renewing}>
                {renewing ? 'Making…' : 'Make a new setup code'}
              </button>
            </div>
          )}
          {command && !expired && left !== null && <p className="mt-2 font-mono text-[11px] text-[#7d7797]">Expires in {left} min · single use</p>}
        </div>
      )}

      <div className="rounded-lg border border-[#e7e2f3] bg-[#ffffff] p-4">
        <p className="d-label mb-4 !text-[10.5px]">{heading}</p>
        {!status && !error && <p className="text-[13px] text-[#6a6483]">Checking…</p>}
        {error && <p className="mb-3 text-[13px] text-[#dc2626]">{error}</p>}
        <ol className="space-y-4">
          {status?.steps.map((s, i) => {
            const isCurrent = i === current;
            return (
              <li key={s.key} className="flex gap-3">
                <span
                  className={`mt-[6px] h-2 w-2 shrink-0 rounded-full ${s.done ? 'bg-[#16a34a]' : isCurrent ? 'd-glow d-pulse bg-[#ca8a04]' : 'bg-[#ddd6f0]'}`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className={`text-[13px] ${s.done ? 'text-[#15803d]' : isCurrent ? 'font-semibold text-[#a16207]' : 'text-[#8d87a8]'}`}>
                    {s.done && <span aria-hidden="true">✓ </span>}
                    {s.title}
                    <span className="sr-only">{s.done ? ' (done)' : isCurrent ? ' (in progress)' : ' (waiting)'}</span>
                  </p>
                  <p className={`mt-0.5 break-words text-[12px] leading-relaxed ${s.done || isCurrent ? 'text-[#6a6483]' : 'text-[#a8a2c0]'} ${s.key === 'wallet' && s.done ? 'font-mono' : ''}`}>
                    {s.detail}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      {showWallet && connected && agent?.address && (
        <div>
          <p className="d-label !text-[10.5px]">Wallet address</p>
          <div className="d-code mt-2 flex items-center gap-3 p-3">
            <p className="min-w-0 flex-1 break-all text-[12.5px] text-[#1b1535]">{agent.address}</p>
            <CopyButton value={agent.address} />
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-[#7d7797]">
            Send tUSD8 here for cards, and a little tQDAY for gas. The stepper flips to <span className="text-[#3a3453]">Funded</span> by itself once the chain shows the deposit.
          </p>
        </div>
      )}

      {status && connected && !rulesDone && agent && (
        <div>
          <p className="d-label !text-[10.5px]">Save the rules</p>
          <p className="mt-2 text-[12px] leading-relaxed text-[#6a6483]">
            Only the owner of <span className="font-mono text-[#3a3453]">{ensName}</span> can save these limits. Set them in the dashboard, or in the agent row in the database. The contract holds the same caps on-chain.
          </p>
          <div className="d-code relative mt-2 p-3.5 pr-20">
            <p className="text-[12.5px] [overflow-wrap:anywhere]">{ensCommand}</p>
            <div className="absolute right-2.5 top-2.5">
              <CopyButton value={ensCommand} />
            </div>
          </div>
          <a className="mt-2 inline-flex items-center gap-1 font-mono text-[11.5px] text-[#6a49d8] no-underline hover:text-[#4c2fb8]" href={`/dashboard/agents`} target="_blank" rel="noreferrer">
            Open {ensName} in the rules app <Icon name="external" className="h-3 w-3" />
          </a>
        </div>
      )}
    </div>
  );
}
