import { getContext } from '@axion402/backend';

/** What this deployment is wired to, read from the server's own configuration. Server only. */
export interface Deployment {
  configured: boolean;
  service: string | null;
  chainId: number | null;
  escrow: string | null;
  usdc: string | null;
  issuer: string | null;
  voucherProvider: string | null;
  testMode: boolean;
  swap: boolean;
  /** An agent to feature on the landing page, from DEMO_AGENT_NAME. */
  demoAgent: string | null;
}

export async function getDeployment(): Promise<Deployment> {
  const demoAgent = process.env.DEMO_AGENT_NAME?.trim() || null;
  try {
    const ctx = await getContext();
    return {
      configured: true,
      service: ctx.service,
      chainId: ctx.chain?.chainId ?? ctx.cfg.CHAIN_ID,
      escrow: ctx.chain?.escrow ?? null,
      usdc: ctx.chain?.usdc ?? ctx.cfg.USDC_ADDRESS,
      issuer: ctx.issuer.name,
      voucherProvider: ctx.vouchers.name,
      testMode: ctx.issuer.testMode,
      swap: Boolean(ctx.uniswap),
      demoAgent,
    };
  } catch (e) {
    console.error('deployment: server is not configured', e);
    return {
      configured: false,
      service: null,
      chainId: null,
      escrow: null,
      usdc: null,
      issuer: null,
      voucherProvider: null,
      testMode: true,
      swap: false,
      demoAgent,
    };
  }
}
