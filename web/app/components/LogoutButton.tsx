'use client';

import { useState } from 'react';

export default function LogoutButton({ className = 'btn btn-ghost py-1.5' }: { className?: string }) {
  const [busy, setBusy] = useState(false);

  async function logout() {
    setBusy(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    } finally {
      window.location.assign('/');
    }
  }

  return (
    <button type="button" className={className} onClick={logout} disabled={busy}>
      {busy ? 'Logging out…' : 'Log out'}
    </button>
  );
}
