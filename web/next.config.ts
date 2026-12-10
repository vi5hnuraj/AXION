import type { NextConfig } from 'next';
import { existsSync } from 'node:fs';
import path from 'node:path';

// One .env.local at the repo root serves every workspace in local dev.
// On Vercel the variables come from the project settings instead.
const repoRoot = path.resolve(process.cwd(), '..');
const rootEnv = path.join(repoRoot, '.env.local');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  transpilePackages: ['@axion402/core', '@axion402/backend'],
  serverExternalPackages: ['@libsql/client', 'libsql'],
  outputFileTracingRoot: repoRoot,
  turbopack: { root: repoRoot },
};

export default nextConfig;
