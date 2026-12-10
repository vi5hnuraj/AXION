'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Hex } from 'viem';
import ApprovalButtons from '@/app/components/ApprovalButtons';
import CopyButton from '@/app/components/dashboard/CopyButton';
import Icon from '@/app/components/dashboard/Icon';
import { ensAgentCommand } from '@/app/lib/agent-state';
import { ENS_APP_URL } from '@/app/lib/format';

function Drawer({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" className="d-fade absolute inset-0 cursor-default bg-[#1b1535]/25" onClick={onClose} />
      <div className="d-drawer relative flex h-full w-full max-w-[500px] flex-col border-l border-[#e7e2f3] bg-[#ffffff] shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#e7e2f3] px-6 py-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[#1b1535]">{title}</h2>
            {sub && <p className="mt-0.5 font-mono text-[11.5px] text-[#6a6483]">{sub}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-[#6a6483] hover:bg-[#f1edfa] hover:text-[#1b1535]" aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="scroll-thin flex-1 space-y-5 overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

function CommandBox({ command }: { command: string }) {
  return (
    <div className="d-code relative p-3.5 pr-20">
      <p className="text-[12.5px] [overflow-wrap:anywhere]">{command}</p>
      <div className="absolute right-2.5 top-2.5">
        <CopyButton value={command} />
      </div>
    </div>
  );
}

/** Opens a panel that turns new limits into the rules update the owner signs. */
export function ChangeLimits({
  ensName,
  address,
  cardCap,
  dailyCap,
  approveAbove,
  label = 'Change limits',
}: {
  ensName: string;
  address: string | null;
  cardCap: string;
  dailyCap: string;
  approveAbove: string | null;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [card, setCard] = useState(cardCap);
  const [daily, setDaily] = useState(dailyCap);
  const [approve, setApprove] = useState(approveAbove ?? '');
  const command = ensAgentCommand(ensName, address, card || '0', daily || '0', approve || null);
  const pause = `npm run ens -- status ${ensName} paused`;
  const resume = `npm run ens -- status ${ensName} active`;
  return (
    <>
      <button type="button" className="d-btn w-full" onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && (
        <Drawer title="Change limits" sub={ensName} onClose={() => setOpen(false)}>
          <p className="text-[13px] leading-relaxed text-[#4e4868]">
            Limits live in {ensName}’s agent rules, so the owner signs the change. The server reads the new values on the next order, and again just before a card is issued.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="d-label !text-[10.5px]">Most per card (USD)</span>
              <input className="d-input mt-2" inputMode="decimal" value={card} onChange={(e) => setCard(e.target.value)} />
            </label>
            <label className="block">
              <span className="d-label !text-[10.5px]">Most per day (USD)</span>
              <input className="d-input mt-2" inputMode="decimal" value={daily} onChange={(e) => setDaily(e.target.value)} />
            </label>
          </div>
          <label className="block">
            <span className="d-label !text-[10.5px]">Ask me to approve above (USD)</span>
            <input className="d-input mt-2" inputMode="decimal" placeholder="Optional" value={approve} onChange={(e) => setApprove(e.target.value)} />
          </label>
          <div>
            <p className="d-label mb-2 !text-[10.5px]">The owner runs</p>
            <CommandBox command={command} />
            <a className="mt-2 inline-flex items-center gap-1 font-mono text-[11.5px] text-[#6a49d8] no-underline hover:text-[#4c2fb8]" href={`/dashboard/agents`} target="_blank" rel="noreferrer">
              Or edit the records in the rules app <Icon name="external" className="h-3 w-3" />
            </a>
          </div>
          <div className="rounded-lg border border-[#ef4444]/25 bg-[#ef4444]/[0.04] p-4">
            <p className="text-[13px] font-medium text-[#b91c1c]">Stop all spending</p>
            <p className="mt-1 text-[12px] leading-relaxed text-[#6a6483]">Pausing stops new orders and refunds paid ones before a card is issued.</p>
            <div className="mt-3 space-y-2">
              <CommandBox command={pause} />
              <p className="text-[12px] text-[#7d7797]">To turn it back on:</p>
              <CommandBox command={resume} />
            </div>
          </div>
        </Drawer>
      )}
    </>
  );
}

/** Shows where to send funds. The dashboard never holds the agent's key, so funding is a plain transfer. */
export function TopUp({ address, explorer }: { address: string | null; explorer: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="d-btn-ghost" onClick={() => setOpen((o) => !o)} disabled={!address} aria-expanded={open}>
          <Icon name="wallet" className="h-3.5 w-3.5" />
          Top up
        </button>
        {explorer ? (
          <a className="d-btn-ghost" href={explorer} target="_blank" rel="noreferrer">
            Explorer
            <Icon name="external" className="h-3 w-3" />
          </a>
        ) : (
          <button type="button" className="d-btn-ghost" disabled>
            Explorer
          </button>
        )}
      </div>
      {open && address && (
        <div className="d-fade mt-3 space-y-2">
          <div className="d-code flex items-center gap-3 p-3">
            <p className="min-w-0 flex-1 break-all text-[12px]">{address}</p>
            <CopyButton value={address} />
          </div>
          <p className="text-[12px] leading-relaxed text-[#7d7797]">Send tUSD8 for cards and a little tQDAY for gas. The balance updates once the chain shows it.</p>
        </div>
      )}
    </div>
  );
}

export function RemoveAgent({ agentId, label }: { agentId: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function remove() {
    if (!window.confirm(`Remove ${label} from your dashboard? Its agent rules, wallet and orders stay as they are.`)) return;
    setBusy(true);
    const res = await fetch(`/api/agents/${agentId}`, { method: 'DELETE' });
    if (res.ok) {
      router.push('/dashboard/agents');
      router.refresh();
    } else {
      setBusy(false);
    }
  }
  return (
    <button type="button" onClick={remove} disabled={busy} className="d-btn-danger w-full">
      {busy ? 'Removing…' : 'Remove from dashboard'}
    </button>
  );
}

/** Approve or reject buttons that refresh the page afterwards. */
export function ApprovalRow({ orderId, service, approver }: { orderId: string; service: string; approver: string | null }) {
  const router = useRouter();
  return <ApprovalButtons orderId={orderId as Hex} service={service} approver={approver} onDone={() => router.refresh()} />;
}
