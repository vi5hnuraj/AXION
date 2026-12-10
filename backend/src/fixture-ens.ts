import type { Config } from './config';
import { FakeEns } from './testing';

/**
 * In-memory ENS for the local demo (`ENS_FIXTURE=1`). The browser flows read an agent's rules
 * from ENS, and a local chain has no names, so the demo start seeds one active agent here.
 * Never enable this on a deployed service.
 */
export function fixtureEns(cfg: Config): FakeEns {
  if (!cfg.ENS_FIXTURE_AGENT_ADDRESS) throw new Error('ENS_FIXTURE=1 needs ENS_FIXTURE_AGENT_ADDRESS');
  const ens = new FakeEns();
  ens.set(cfg.DEMO_AGENT_NAME ?? 'shopper.local.eth', cfg.ENS_FIXTURE_AGENT_ADDRESS, {
    status: 'active',
    cardCap: cfg.ENS_FIXTURE_CARD_CAP,
    dailyCap: cfg.ENS_FIXTURE_DAILY_CAP,
  });
  return ens;
}
