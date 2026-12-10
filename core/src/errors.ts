export const ERROR_STATUS = {
  invalid_request: 400,
  invalid_amount: 400,
  invalid_webhook_url: 400,
  missing_idempotency_key: 400,
  bad_signature: 401,
  stale_signature: 401,
  replayed_signature: 401,
  unknown_agent: 401,
  invalid_credentials: 401,
  not_signed_in: 401,
  invalid_token: 401,
  policy_blocked: 403,
  not_approver: 403,
  not_found: 404,
  username_taken: 409,
  email_taken: 409,
  agent_exists: 409,
  idempotency_conflict: 409,
  not_ready: 409,
  wrong_phase: 409,
  too_many_attempts: 429,
  ens_unavailable: 503,
  chain_unavailable: 503,
  issuer_unavailable: 503,
  swap_unavailable: 503,
  not_configured: 503,
  internal: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export interface ErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    rule?: string;
    details?: Record<string, unknown>;
  };
}

export class AxionError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly rule?: string;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, opts: { rule?: string; details?: Record<string, unknown> } = {}) {
    super(message);
    this.name = 'AxionError';
    this.code = code;
    this.status = ERROR_STATUS[code];
    this.rule = opts.rule;
    this.details = opts.details;
  }

  toBody(): ErrorBody {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.rule ? { rule: this.rule } : {}),
        ...(this.details ? { details: this.details } : {}),
      },
    };
  }

  static fromBody(status: number, body: unknown): AxionError {
    const e = (body as ErrorBody | undefined)?.error;
    if (e && typeof e.code === 'string' && e.code in ERROR_STATUS) {
      return new AxionError(e.code, e.message ?? e.code, { rule: e.rule, details: e.details });
    }
    return new AxionError('internal', `HTTP ${status}`);
  }
}
