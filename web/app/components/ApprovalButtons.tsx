'use client';

import { useState } from 'react';
import { approvalMessage, type ApprovalDecision } from '@axion402/core';
import { getAddress, isAddress, isAddressEqual, stringToHex, type Hex } from 'viem';
import { shortHex } from '@/app/lib/format';
import type { ApiErrorBody } from '@/app/lib/types';

interface Eip1193Provider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

export interface ApprovalButtonsProps {
  orderId: Hex;
  /** The service's agent name; the signed message names it so it cannot be replayed elsewhere. */
  service: string;
  /** The address in the agent's axion.approver record. */
  approver: string | null;
  onDone: () => void;
}

function describe(e: unknown): string {
  const err = e as { code?: number; message?: string };
  if (err?.code === 4001) return 'The wallet request was cancelled.';
  return err?.message ?? 'Something went wrong.';
}

/**
 * Lets the approver the owner set approve or reject a parked order by signing a message in their
 * browser wallet. The server checks the signature against the axion.approver record.
 */
export default function ApprovalButtons({ orderId, service, approver, onDone }: ApprovalButtonsProps) {
  const [busy, setBusy] = useState<ApprovalDecision | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function decide(decision: ApprovalDecision) {
    setNote(null);
    const wallet = typeof window === 'undefined' ? undefined : window.ethereum;
    if (!wallet) {
      setNote({ ok: false, text: 'No browser wallet found. Open this page in a browser with the approver’s wallet.' });
      return;
    }
    setBusy(decision);
    try {
      const accounts = (await wallet.request({ method: 'eth_requestAccounts' })) as string[];
      const account = accounts[0];
      if (!account || !isAddress(account)) throw new Error('No wallet account was selected.');
      if (approver && isAddress(approver) && !isAddressEqual(getAddress(account), getAddress(approver))) {
        throw new Error(`Switch to the approver wallet ${shortHex(approver)}. The connected one is ${shortHex(account)}.`);
      }

      // One retry if our clock differs from the server's by more than the signing window.
      let offset = 0;
      for (let attempt = 0; attempt < 2; attempt++) {
        const timestamp = Date.now() + offset;
        const message = approvalMessage({ service, orderId, decision, timestamp });
        const signature = (await wallet.request({ method: 'personal_sign', params: [stringToHex(message), account] })) as Hex;
        const res = await fetch(`/v1/orders/${orderId}/approval`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ decision, timestamp, signature }),
        });
        const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
        if (res.ok) {
          setNote({ ok: true, text: decision === 'approve' ? 'Approved. The agent can pay now.' : 'Rejected.' });
          onDone();
          return;
        }
        const serverTime = body?.error?.details?.server_time;
        if (body?.error?.code === 'stale_signature' && typeof serverTime === 'number' && attempt === 0) {
          offset = serverTime - Date.now();
          continue;
        }
        throw new Error(body?.error?.message ?? `The server answered ${res.status}`);
      }
    } catch (e) {
      setNote({ ok: false, text: describe(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-2">
      <div className="flex gap-2">
        <button className="btn btn-success px-3 py-1" disabled={busy !== null} onClick={() => decide('approve')}>
          {busy === 'approve' ? 'Waiting for wallet…' : 'Approve'}
        </button>
        <button className="btn btn-danger px-3 py-1" disabled={busy !== null} onClick={() => decide('reject')}>
          {busy === 'reject' ? 'Waiting for wallet…' : 'Reject'}
        </button>
      </div>
      {note && <p className={`mt-2 text-xs ${note.ok ? 'text-green-300' : 'text-red-300'}`}>{note.text}</p>}
    </div>
  );
}
