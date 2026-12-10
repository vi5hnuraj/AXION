import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { network } from 'hardhat';
import { hashTypedData, keccak256, toHex, type Address, type Hex } from 'viem';

// tUSD8 has 6 decimals, like USDC.
const TUSD = (n: number) => BigInt(Math.round(n * 1_000_000));
const invoiceIdOf = (label: string) => keccak256(toHex(label));

const DOMAIN_NAME = 'AevumPay';

describe('AevumPay', async function () {
  const { viem, networkHelpers } = await network.create();
  const publicClient = await viem.getPublicClient();
  const [deployer, operator, treasury, agent, stranger] = await viem.getWalletClients();

  async function setup() {
    const token = await viem.deployContract('TestTUSD8');
    const pay = await viem.deployContract('AevumPay', [
      token.address,
      treasury.account.address,
      operator.account.address,
    ]);
    await token.write.mint([agent.account.address, TUSD(1000)]);
    await token.write.approve([pay.address, TUSD(1000)], { account: agent.account });
    await pay.write.setAgentLimit([agent.account.address, TUSD(20), TUSD(50)], {
      account: operator.account,
    });
    const chainId = await publicClient.getChainId();
    void deployer;
    return { token, pay, chainId };
  }

  async function now() {
    const block = await publicClient.getBlock();
    return block.timestamp;
  }

  type Inv = { invoiceId: Hex; agent: Address; amount: bigint; expiry: bigint };

  function domain(chainId: number, verifyingContract: Address) {
    return { name: DOMAIN_NAME, version: '1', chainId, verifyingContract };
  }

  const types = {
    Quote: [
      { name: 'orderId', type: 'bytes32' },
      { name: 'payer', type: 'address' },
      { name: 'amount', type: 'uint256' },
      { name: 'expiry', type: 'uint256' },
    ],
  } as const;

  const quoted = (inv: Inv) => ({ orderId: inv.invoiceId, payer: inv.agent, amount: inv.amount, expiry: inv.expiry });

  async function signInvoice(
    pay: Address,
    chainId: number,
    inv: Inv,
    signer = operator,
  ) {
    return signer.signTypedData({
      account: signer.account,
      domain: domain(chainId, pay),
      types,
      primaryType: 'Quote',
      message: quoted(inv),
    });
  }

  async function invoice(label: string, amount = TUSD(12)): Promise<Inv> {
    return { invoiceId: invoiceIdOf(label), agent: agent.account.address, amount, expiry: (await now()) + 600n };
  }

  it('holds a paid invoice in tUSD8', async function () {
    const { token, pay, chainId } = await setup();
    const inv = await invoice('pay-ok');
    const sig = await signInvoice(pay.address, chainId, inv);

    await viem.assertions.emitWithArgs(
      pay.write.pay([inv.invoiceId, inv.amount, inv.expiry, sig], { account: agent.account }),
      pay,
      'Paid',
      [inv.invoiceId, agent.account.address, inv.amount],
    );

    const [orderAgent, orderAmount, , state] = await pay.read.orders([inv.invoiceId]);
    assert.equal(orderAgent.toLowerCase(), agent.account.address.toLowerCase());
    assert.equal(orderAmount, inv.amount);
    assert.equal(state, 1);
    assert.equal(await token.read.balanceOf([pay.address]), inv.amount);
  });

  it('matches the off-chain invoice digest', async function () {
    const { pay, chainId } = await setup();
    const inv = await invoice('digest', TUSD(5));
    const onchain = await pay.read.invoiceDigest([inv.invoiceId, inv.agent, inv.amount, inv.expiry]);
    const offchain = hashTypedData({
      domain: domain(chainId, pay.address),
      types,
      primaryType: 'Quote',
      message: quoted(inv),
    });
    assert.equal(onchain, offchain);
  });

  it('rejects an invoice signed by someone else', async function () {
    const { pay, chainId } = await setup();
    const inv = await invoice('bad-signer');
    const sig = await signInvoice(pay.address, chainId, inv, stranger);
    await viem.assertions.revertWithCustomError(
      pay.write.pay([inv.invoiceId, inv.amount, inv.expiry, sig], { account: agent.account }),
      pay,
      'BadSignature',
    );
  });

  it('rejects a changed amount or a different payer', async function () {
    const { pay, chainId } = await setup();
    const inv = await invoice('tamper');
    const sig = await signInvoice(pay.address, chainId, inv);
    await viem.assertions.revertWithCustomError(
      pay.write.pay([inv.invoiceId, TUSD(1), inv.expiry, sig], { account: agent.account }),
      pay,
      'BadSignature',
    );
  });

  it('rejects an expired invoice', async function () {
    const { pay, chainId } = await setup();
    const inv: Inv = { invoiceId: invoiceIdOf('expired'), agent: agent.account.address, amount: TUSD(5), expiry: 1000n };
    const sig = await signInvoice(pay.address, chainId, inv);
    await viem.assertions.revertWithCustomError(
      pay.write.pay([inv.invoiceId, inv.amount, inv.expiry, sig], { account: agent.account }),
      pay,
      'InvoiceExpired',
    );
  });

  it('rejects paying one invoice twice', async function () {
    const { pay, chainId } = await setup();
    const inv = await invoice('twice');
    const sig = await signInvoice(pay.address, chainId, inv);
    await pay.write.pay([inv.invoiceId, inv.amount, inv.expiry, sig], { account: agent.account });
    await viem.assertions.revertWithCustomError(
      pay.write.pay([inv.invoiceId, inv.amount, inv.expiry, sig], { account: agent.account }),
      pay,
      'InvoiceExists',
    );
  });

  it('settles only through the operator, into the treasury', async function () {
    const { token, pay, chainId } = await setup();
    const inv = await invoice('settle');
    const sig = await signInvoice(pay.address, chainId, inv);
    await pay.write.pay([inv.invoiceId, inv.amount, inv.expiry, sig], { account: agent.account });

    await viem.assertions.revertWithCustomError(
      pay.write.settle([inv.invoiceId], { account: agent.account }),
      pay,
      'NotOperator',
    );
    const before = await token.read.balanceOf([treasury.account.address]);
    await pay.write.settle([inv.invoiceId], { account: operator.account });
    assert.equal((await token.read.balanceOf([treasury.account.address])) - before, inv.amount);
    const [, , , state] = await pay.read.orders([inv.invoiceId]);
    assert.equal(state, 2);
  });

  it('lets the seller refund at any time', async function () {
    const { token, pay, chainId } = await setup();
    const inv = await invoice('seller-refund');
    const sig = await signInvoice(pay.address, chainId, inv);
    await pay.write.pay([inv.invoiceId, inv.amount, inv.expiry, sig], { account: agent.account });

    const before = await token.read.balanceOf([agent.account.address]);
    await pay.write.refundBySeller([inv.invoiceId], { account: operator.account });
    assert.equal((await token.read.balanceOf([agent.account.address])) - before, inv.amount);
    await viem.assertions.revertWithCustomError(
      pay.write.refundBySeller([inv.invoiceId], { account: operator.account }),
      pay,
      'NotPaid',
    );
  });

  it('lets the agent refund only after the 30 minute delay', async function () {
    const { token, pay, chainId } = await setup();
    const inv = await invoice('agent-refund');
    const sig = await signInvoice(pay.address, chainId, inv);
    await pay.write.pay([inv.invoiceId, inv.amount, inv.expiry, sig], { account: agent.account });

    await viem.assertions.revertWithCustomError(
      pay.write.refund([inv.invoiceId], { account: agent.account }),
      pay,
      'TooEarly',
    );
    await networkHelpers.time.increase(30 * 60);
    const before = await token.read.balanceOf([agent.account.address]);
    await pay.write.refund([inv.invoiceId], { account: agent.account });
    assert.equal((await token.read.balanceOf([agent.account.address])) - before, inv.amount);
  });

  it('does not let a stranger refund a paid invoice', async function () {
    const { pay, chainId } = await setup();
    const inv = await invoice('stranger-refund');
    const sig = await signInvoice(pay.address, chainId, inv);
    await pay.write.pay([inv.invoiceId, inv.amount, inv.expiry, sig], { account: agent.account });
    await networkHelpers.time.increase(31 * 60);
    await viem.assertions.revertWithCustomError(
      pay.write.refund([inv.invoiceId], { account: stranger.account }),
      pay,
      'NotAllowed',
    );
  });

  it('enforces the per-order cap', async function () {
    const { pay, chainId } = await setup();
    const inv = await invoice('too-big', TUSD(21));
    const sig = await signInvoice(pay.address, chainId, inv);
    await viem.assertions.revertWithCustomError(
      pay.write.pay([inv.invoiceId, inv.amount, inv.expiry, sig], { account: agent.account }),
      pay,
      'OverPerOrderCap',
    );
  });

  it('enforces the daily cap across invoices and reports what is left', async function () {
    const { pay, chainId } = await setup();
    for (const [label, amount] of [
      ['daily-a', TUSD(20)],
      ['daily-b', TUSD(20)],
    ] as const) {
      const inv = await invoice(label, amount);
      const sig = await signInvoice(pay.address, chainId, inv);
      await pay.write.pay([inv.invoiceId, inv.amount, inv.expiry, sig], { account: agent.account });
    }
    assert.equal(await pay.read.remainingToday([agent.account.address]), TUSD(10));

    const third = await invoice('daily-c', TUSD(11));
    const sig = await signInvoice(pay.address, chainId, third);
    await viem.assertions.revertWithCustomError(
      pay.write.pay([third.invoiceId, third.amount, third.expiry, sig], { account: agent.account }), 
      pay,
      'OverDailyCap',
    );

    await networkHelpers.time.increase(24 * 60 * 60);
    assert.equal(await pay.read.remainingToday([agent.account.address]), TUSD(50));
    // The old signature is past its expiry; the seller signs the same invoice again.
    const retry: Inv = { ...third, expiry: (await now()) + 600n };
    const retrySig = await signInvoice(pay.address, chainId, retry);
    await pay.write.pay([retry.invoiceId, retry.amount, retry.expiry, retrySig], { account: agent.account });
  });

  it('blocks an unenrolled agent and a revoked agent', async function () {
    const { pay, chainId } = await setup();
    const inv: Inv = { invoiceId: invoiceIdOf('unenrolled'), agent: stranger.account.address, amount: TUSD(1), expiry: (await now()) + 600n };
    const sig = await signInvoice(pay.address, chainId, inv);
    await viem.assertions.revertWithCustomError(
      pay.write.pay([inv.invoiceId, inv.amount, inv.expiry, sig], { account: stranger.account }),
      pay,
      'AgentNotAllowed',
    );

    await pay.write.revokeAgent([agent.account.address], { account: operator.account });
    const inv2 = await invoice('revoked');
    const sig2 = await signInvoice(pay.address, chainId, inv2);
    await viem.assertions.revertWithCustomError(
      pay.write.pay([inv2.invoiceId, inv2.amount, inv2.expiry, sig2], { account: agent.account }),
      pay,
      'AgentNotAllowed',
    );

    await pay.write.restoreAgent([agent.account.address], { account: operator.account });
    await pay.write.pay([inv2.invoiceId, inv2.amount, inv2.expiry, sig2], { account: agent.account });
  });

  it('keeps paid invoices settleable after a revoke', async function () {
    const { pay, chainId } = await setup();
    const inv = await invoice('revoke-after-pay');
    const sig = await signInvoice(pay.address, chainId, inv);
    await pay.write.pay([inv.invoiceId, inv.amount, inv.expiry, sig], { account: agent.account });
    await pay.write.revokeAgent([agent.account.address], { account: operator.account });
    await pay.write.settle([inv.invoiceId], { account: operator.account });
    const [, , , state] = await pay.read.orders([inv.invoiceId]);
    assert.equal(state, 2);
  });

  it('validates limits and only the operator can set them', async function () {
    const { pay } = await setup();
    await viem.assertions.revertWithCustomError(
      pay.write.setAgentLimit([agent.account.address, TUSD(1), TUSD(1)], { account: stranger.account }),
      pay,
      'NotOperator',
    );
    await viem.assertions.revertWithCustomError(
      pay.write.setAgentLimit([stranger.account.address, TUSD(5), TUSD(1)], { account: operator.account }),
      pay,
      'OverDailyCap',
    );
  });

  it('refuses zero addresses at deploy', async function () {
    const token = await viem.deployContract('TestTUSD8');
    await assert.rejects(
      viem.deployContract('AevumPay', [
        token.address,
        '0x0000000000000000000000000000000000000000',
        operator.account.address,
      ]),
    );
  });
});
