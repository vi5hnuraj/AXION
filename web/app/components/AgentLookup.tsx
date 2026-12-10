'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export default function AgentLookup({ initial }: { initial?: string | null }) {
  const router = useRouter();
  const [name, setName] = useState(initial ?? '');

  return (
    <form
      className="flex max-w-xl gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const n = name.trim();
        if (n) router.push(`/agents/${encodeURIComponent(n)}`);
      }}
    >
      <input
        className="field font-mono"
        placeholder="shopper.alice.eth"
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label="Agent's agent name"
        spellCheck={false}
        autoCapitalize="none"
        autoComplete="off"
      />
      <button className="btn btn-primary shrink-0" type="submit">
        Look up
      </button>
    </form>
  );
}
