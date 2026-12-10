import hardhatToolboxViemPlugin from '@nomicfoundation/hardhat-toolbox-viem';
import { configVariable, defineConfig } from 'hardhat/config';
import { existsSync } from 'node:fs';
import path from 'node:path';

// Keys live in the repo-root .env.local, shared with the server and scripts.
const rootEnv = path.resolve(import.meta.dirname, '..', '.env.local');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export default defineConfig({
  plugins: [hardhatToolboxViemPlugin],
  solidity: {
    profiles: {
      default: {
        version: '0.8.28',
        settings: {
          optimizer: { enabled: true, runs: 200 },
          // QDay Aevum Testnet runs the Shanghai EVM.
          evmVersion: 'shanghai',
        },
      },
    },
  },
  networks: {
    hardhatMainnet: {
      type: 'edr-simulated',
      chainType: 'l1',
    },
    aevum: {
      type: 'http',
      chainType: 'l1',
      url: configVariable('AEVUM_RPC_URL'),
      accounts: [configVariable('DEPLOYER_PRIVATE_KEY')],
    },
  },
  verify: {
    etherscan: {
      apiKey: configVariable('ETHERSCAN_API_KEY'),
    },
  },
});
