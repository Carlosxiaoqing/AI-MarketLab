import { build } from 'esbuild';
await build({ entryPoints: { server: 'server.ts', worker: 'backend/worker.ts', 'manage-users': 'backend/manage-users.ts', 'check-sandbox': 'backend/check-sandbox.ts' },
  outdir: 'dist-server', bundle: true, platform: 'node', target: 'node22', format: 'esm', packages: 'external' });
