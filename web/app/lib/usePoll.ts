'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ApiErrorBody } from './types';

export interface PollError {
  code: string | null;
  message: string;
}

export interface Poll<T> {
  data: T | null;
  error: PollError | null;
  loading: boolean;
  /** When the last successful response arrived (ms). */
  updatedAt: number | null;
  refresh: () => void;
}

/**
 * Fetches a JSON URL now and every `intervalMs` after each response, skipping while the tab is hidden.
 * Keeps the last good data when a later request fails.
 */
export function usePoll<T>(url: string, intervalMs = 3000): Poll<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<PollError | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();

    const run = async () => {
      if (document.hidden) {
        timer = setTimeout(run, intervalMs);
        return;
      }
      try {
        const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
        const body = (await res.json().catch(() => null)) as (T & ApiErrorBody) | null;
        if (stopped) return;
        if (res.ok && body) {
          setData(body);
          setError(null);
          setUpdatedAt(Date.now());
        } else {
          setError({ code: body?.error?.code ?? null, message: body?.error?.message ?? `The server answered ${res.status}` });
        }
      } catch (e) {
        if (stopped) return;
        setError({ code: null, message: e instanceof Error ? e.message : 'Request failed' });
      }
      if (!stopped) {
        setLoading(false);
        timer = setTimeout(run, intervalMs);
      }
    };

    void run();
    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [url, intervalMs, nonce]);

  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  return { data, error, loading, updatedAt, refresh };
}
