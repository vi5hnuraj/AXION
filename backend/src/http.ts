import { AxionError } from '@axion402/core';
import { ZodError } from 'zod';

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });
}

export function errorResponse(e: unknown): Response {
  if (e instanceof AxionError) return json(e.status, e.toBody());
  if (e instanceof ZodError) {
    const message = e.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
    return json(400, new AxionError('invalid_request', message).toBody());
  }
  console.error(JSON.stringify({ event: 'unhandled_error', error: e instanceof Error ? e.stack : String(e) }));
  return json(500, new AxionError('internal', 'Something went wrong on our side').toBody());
}

export function parseJson(raw: string): unknown {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new AxionError('invalid_request', 'Body is not valid JSON');
  }
}
