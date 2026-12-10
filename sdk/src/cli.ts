#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { agentSetupMessage, formatUsdcUnits } from '@axion402/core';
import { formatEther, isAddressEqual, type Hex } from 'viem';
import { buy, explain, openAgent, summarize } from './agent';
import { Payer } from './chain';
import { checkout } from './checkout';
import { axionHome, readConfig, writeConfig } from './config';
import { ensClient, resolveAgent, resolveService } from './ens';
import { startMcp } from './mcp';
import { createWallet, hasWallet, loadWallet } from './wallet';

const HELP = `axion: buy single-use cards for an AI agent, within limits its owner sets in ENS

  axion onboard --claim <code> --url <dashboard>
                                      set up from the dashboard: creates the wallet if
                                      needed and links it to the agent you created there
  axion init                          create the agent wallet
  axion link <agent.eth> [options]    use this ENS name; checks it points at the wallet,
                                      approves the escrow for tUSD8 once
      --service <name.eth>            service ENS name (default axion402.eth)
      --api <url> --escrow <0x…>      skip the service lookup (local development)
      --rpc <url> --chain-id <id>
  axion balance                       ETH, tUSD8 and today's budget
  axion buy <usd> --merchant <host> [--sku s] [--note n] [--webhook url] [--voucher]
                                      --voucher buys a gift card or prepaid Visa reward
                                      --webhook gets a signed POST when the order is final
  axion resume [key]                  continue a purchase that stopped part-way
  axion status [order-id]
  axion checkout <order-id> <url> <sku>
  axion card <order-id>               print the full card (avoid in agent logs)
  axion refund <order-id>             take your tUSD8 back from the escrow yourself
                                      (allowed 30 minutes after paying, if never settled)
  axion mcp                           run the MCP server on stdio

  AXION_HOME (default ~/.axion402) holds wallet.json, config.json and purchase progress.`;

const out = (v: unknown) => console.log(typeof v === 'string' ? v : JSON.stringify(v, null, 2));
const log = (m: string) => console.error(`· ${m}`);

async function main(argv: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      service: { type: 'string' },
      api: { type: 'string' },
      escrow: { type: 'string' },
      rpc: { type: 'string' },
      'chain-id': { type: 'string' },
      merchant: { type: 'string' },
      webhook: { type: 'string' },
      claim: { type: 'string' },
      url: { type: 'string' },
      sku: { type: 'string' },
      note: { type: 'string' },
      voucher: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const [cmd, ...args] = positionals;
  const home = axionHome();

  switch (cmd) {
    case 'onboard': {
      const code = values.claim?.trim();
      const base = values.url?.trim().replace(/\/+$/, '');
      if (!code || !base) throw new Error('Usage: axion onboard --claim <code> --url <dashboard url>');
      const account = hasWallet(home) ? loadWallet(home) : createWallet(home);
      log(`agent wallet ${account.address}`);
      const signature = await account.signMessage({ message: agentSetupMessage(code, account.address) });
      const res = await fetch(`${base}/api/agents/claim`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, address: account.address, signature }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        agent?: string;
        card_cap_usd?: string | null;
        daily_cap_usd?: string | null;
        error?: { message?: string };
      };
      if (!res.ok || !body.agent) throw new Error(body.error?.message ?? `setup failed (HTTP ${res.status})`);
      writeConfig(home, { agent: body.agent, api_url: base, ...(values.service ? { service: values.service } : {}) });
      out(`Linked to ${body.agent}.
Agent wallet: ${account.address}

The dashboard now shows this wallet. Your operator still needs to:
  1. save ${body.agent}'s rules in ENS (address ${account.address}, card cap $${body.card_cap_usd ?? '?'}, daily cap $${body.daily_cap_usd ?? '?'}),
  2. send this wallet tUSD8 and a little tQDAY for gas.
Then buy with: axion buy <usd> --merchant <host>`);
      return;
    }

    case 'init': {
      if (hasWallet(home)) {
        out(`Wallet already exists: ${loadWallet(home).address}`);
        return;
      }
      const account = createWallet(home);
      out(`Agent wallet: ${account.address}

Next:
  1. In the ENS app, set the address record of your agent's name (e.g. shopper.<you>.eth) to this address,
     and its text records axion.status=active, axion.card-cap, axion.daily-cap.
  2. Send this address a little Aevum ETH (for gas and swaps).
  3. Run: axion link shopper.<you>.eth`);
      return;
    }

    case 'link': {
      const name = args[0];
      if (!name) throw new Error('Usage: axion link <agent.eth>');
      const cfg = writeConfig(home, {
        agent: name,
        ...(values.service ? { service: values.service } : {}),
        ...(values.api ? { api_url: values.api } : {}),
        ...(values.escrow ? { escrow: values.escrow } : {}),
        ...(values.rpc ? { rpc_url: values.rpc } : {}),
        ...(values['chain-id'] ? { chain_id: Number(values['chain-id']) } : {}),
      });
      const account = loadWallet(home);
      let escrow = cfg.escrow as Hex | undefined;
      if (cfg.chain_id === 11155111) {
        const ens = ensClient(cfg.rpc_url);
        const points = await resolveAgent(ens, name);
        if (!points) throw new Error(`${name} has no address record yet. Set it to ${account.address} in the ENS app.`);
        if (!isAddressEqual(points, account.address)) {
          throw new Error(`${name} points at ${points}, not this wallet (${account.address}).`);
        }
        log(`${name} points at this wallet`);
        if (!escrow || !cfg.api_url) {
          const svc = await resolveService(ens, cfg.service);
          escrow ??= svc.escrow;
          log(`${cfg.service}: api ${svc.api}, escrow ${svc.escrow}`);
        }
      }
      if (!escrow) throw new Error('No escrow address: pass --escrow or set axion.escrow on the service name');
      const payer = new Payer({ account, chainId: cfg.chain_id, rpcUrl: cfg.rpc_url, escrow });
      if ((await payer.allowance()) > 0n) {
        log('escrow already approved for tUSD8');
      } else if ((await payer.ethBalance()) === 0n) {
        log('no ETH for gas yet; the escrow approval will happen on the first purchase');
      } else {
        log(`approving escrow for tUSD8: ${await payer.approveEscrow()}`);
      }
      out({ agent: name, wallet: account.address, service: cfg.service, escrow });
      return;
    }

    case 'balance': {
      const a = await openAgent();
      const [eth, usdc, budget] = await Promise.all([a.payer.ethBalance(), a.payer.usdcBalance(), a.client.budget()]);
      out({ wallet: a.account.address, eth: formatEther(eth), usdc: formatUsdcUnits(usdc), budget });
      return;
    }

    case 'buy': {
      const amount = args[0];
      if (!amount) throw new Error('Usage: axion buy <usd> --merchant <host>');
      const a = await openAgent();
      const { order, record } = await buy(a, { amountUsd: amount, product: values.voucher ? 'voucher' : 'card', merchant: values.merchant, sku: values.sku, note: values.note, webhookUrl: values.webhook }, log);
      out(summarize(order, record.key, record.swap_tx));
      return;
    }

    case 'resume': {
      const a = await openAgent();
      const key = args[0];
      if (!key) {
        out(a.store.unfinished().map((r) => ({ key: r.key, amount_usd: r.amount_usd, phase: r.phase, order_id: r.order_id })));
        return;
      }
      const { order, record } = await buy(a, { resumeKey: key }, log);
      out(summarize(order, record.key, record.swap_tx));
      return;
    }

    case 'status': {
      const a = await openAgent();
      out(args[0] ? summarize(await a.client.getOrder(args[0] as Hex)) : (await a.client.listOrders()).map((o) => summarize(o)));
      return;
    }

    case 'checkout': {
      const [id, url, sku] = args;
      if (!id || !url || !sku) throw new Error('Usage: axion checkout <order-id> <url> <sku>');
      const a = await openAgent();
      out(await checkout(a.client, { orderId: id as Hex, checkoutUrl: url, sku }));
      return;
    }

    case 'card': {
      if (!args[0]) throw new Error('Usage: axion card <order-id>');
      out(await (await openAgent()).client.card(args[0] as Hex));
      return;
    }

    case 'refund': {
      if (!args[0]) throw new Error('Usage: axion refund <order-id>');
      const a = await openAgent();
      out({ refunded: await a.payer.refundSelf(args[0] as Hex) });
      return;
    }

    case 'mcp':
      await startMcp({ home });
      return;

    case 'config':
      out(readConfig(home));
      return;

    default:
      out(HELP);
      if (cmd && cmd !== 'help' && !values.help) process.exitCode = 1;
  }
}

main(process.argv.slice(2)).catch((e) => {
  console.error(`axion: ${explain(e)}`);
  process.exitCode = 1;
});
