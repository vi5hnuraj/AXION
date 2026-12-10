'use client';

import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import Icon from '@/app/components/dashboard/Icon';
import SetupPanel from '@/app/components/dashboard/SetupPanel';

interface Created {
  agent: { id: string; label: string; ens_name: string };
  claim_code: string;
}

type Fields = Record<string, string>;

/** Create an agent, then follow its setup live without leaving the drawer. */
export default function NewAgentDrawer({ closeHref }: { closeHref: string }) {
  const router = useRouter();
  const formId = useId();
  const [created, setCreated] = useState<Created | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Fields>({});

  function close() {
    router.push(created ? `/dashboard/agents/${created.agent.id}` : closeHref);
    router.refresh();
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const body = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const res = await fetch('/api/agents', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: { message?: string; details?: { fields?: Fields } } } | null;
        const fields = data?.error?.details?.fields;
        if (fields && Object.keys(fields).length) setFieldErrors(fields);
        else setError(data?.error?.message ?? 'Could not create the agent');
        return;
      }
      setCreated((await res.json()) as Created);
      router.refresh();
    } catch {
      setError('Could not create the agent. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const input = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement>, hint?: string) => {
    const id = `${formId}-${name}`;
    const descriptionId = `${id}-description`;
    const fieldError = fieldErrors[name];
    return (
      <div>
        <label htmlFor={id} className="d-label !text-[10.5px]">{label}</label>
        <input id={id} name={name} className="d-input mt-2" aria-invalid={Boolean(fieldError)} aria-describedby={fieldError || hint ? descriptionId : undefined} {...props} />
        {fieldError ? (
          <p id={descriptionId} role="alert" className="mt-1.5 text-[12px] text-[#dc2626]">{fieldError}</p>
        ) : hint ? (
          <p id={descriptionId} className="mt-1.5 text-[12px] leading-relaxed text-[#7d7797]">{hint}</p>
        ) : null}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={created ? 'Set up agent' : 'New agent'}>
      <button type="button" aria-label="Close" className="d-fade absolute inset-0 cursor-default bg-[#1b1535]/25" onClick={close} />
      <div className="d-drawer relative flex h-full w-full max-w-[540px] flex-col border-l border-[#e7e2f3] bg-[#ffffff] shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#e7e2f3] px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-[#1b1535]">{created ? `Set up ${created.agent.label}` : 'New agent'}</h2>
            <p className="mt-0.5 font-mono text-[11.5px] text-[#6a6483]">{created ? created.agent.ens_name : 'Step 1 of 2 · name and limits'}</p>
          </div>
          <button type="button" onClick={close} className="rounded-md p-1 text-[#6a6483] hover:bg-[#f1edfa] hover:text-[#1b1535]" aria-label="Close">
            <Icon name="close" />
          </button>
        </div>

        <div className="scroll-thin flex-1 overflow-y-auto px-6 py-5">
          {created ? (
            <SetupPanel agentId={created.agent.id} ensName={created.agent.ens_name} code={created.claim_code} refreshOnChange />
          ) : (
            <form onSubmit={submit} className="space-y-5" noValidate>
              <p className="text-[13px] leading-relaxed text-[#4e4868]">
                Name the agent and set the limits it runs under. Next you get a one-time setup code: the agent’s CLI makes its own wallet and uses the code to link it here. No key
                ever leaves the agent’s machine.
              </p>
              {input('label', 'Label', { placeholder: 'research-bot', required: true, autoFocus: true, maxLength: 40, autoComplete: 'off' })}
              {input(
                'ens_name',
                'agent name',
                { placeholder: 'shopper.yourname.eth', required: true, autoCapitalize: 'none', spellCheck: false, autoComplete: 'off' },
                'A Aevum agent name you own, or a subname of one. Its records hold the limits the server enforces.',
              )}
              <div className="grid grid-cols-2 gap-3">
                {input('card_cap_usd', 'Most per card (USD)', { inputMode: 'decimal', defaultValue: '20' })}
                {input('daily_cap_usd', 'Most per day (USD)', { inputMode: 'decimal', defaultValue: '50' })}
              </div>
              {input('approve_above_usd', 'Ask me to approve above (USD)', { inputMode: 'decimal', placeholder: 'Optional' }, 'Orders above this wait in Approvals for the approver’s signature.')}
              {error && <p role="alert" className="rounded-md border border-[#ef4444]/30 bg-[#ef4444]/10 px-3 py-2 text-[13px] text-[#b91c1c]">{error}</p>}
              <button type="submit" className="d-btn w-full !py-2.5 !text-[13px]" disabled={busy}>
                {busy ? 'Creating…' : 'Create agent'}
              </button>
            </form>
          )}
        </div>

        {created && (
          <div className="border-t border-[#e7e2f3] px-6 py-3.5">
            <button type="button" onClick={close} className="d-btn-ghost w-full !py-2.5">
              Close · setup continues on its own
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
