import { build as viteBuild } from 'vite';
import { build as bundle } from 'esbuild';
import { writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const releaseId = 'web-' + Date.now().toString(36);
const securityHeaders = JSON.parse(await readFile('deploy/security-headers.json', 'utf8'));
const routes = JSON.parse(await readFile('deploy/static-routes.json', 'utf8'));
const runtime = JSON.parse(await readFile('deploy/browser-python-assets.json', 'utf8'));
for (const asset of runtime.files) {
  const bytes = await readFile(`public/python/${runtime.version}/${asset.name}`);
  if (createHash('sha256').update(bytes).digest('hex') !== asset.sha256) throw new Error(`Python asset integrity failure: ${asset.name}`);
}

await viteBuild({
  mode: 'cloudflare-preview',
  define: { 'import.meta.env.VITE_WEB_PREVIEW': JSON.stringify('true'), 'import.meta.env.VITE_RELEASE_ID': JSON.stringify(releaseId) },
  build: { outDir: 'dist-cloudflare' },
});
await bundle({
  entryPoints: ['deploy/cloudflare-preview.ts'],
  outfile: 'dist-cloudflare/_worker.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  external: ['node:buffer'],
  define: { __RELEASE_ID__: JSON.stringify(releaseId) },
  minify: true,
  sourcemap: false,
});
await writeFile('dist-cloudflare/robots.txt', 'User-agent: *\nDisallow: /\n');
const headers = ['/*', ...Object.entries({ ...securityHeaders, 'X-QuantDash-Version': releaseId, 'X-QuantDash-Handler': 'static' }).map(([key, value]) => '  ' + key + ': ' + value),
  '/assets/*', '  Cache-Control: public, max-age=31536000, immutable',
  '/python/' + runtime.version + '/*', '  Cache-Control: public, max-age=31536000, immutable',
  '/', '  Cache-Control: no-cache', '/index.html', '  Cache-Control: no-cache'].join('\n') + '\n';
await writeFile('dist-cloudflare/_headers', headers);
await writeFile('dist-cloudflare/_routes.json', JSON.stringify(routes, null, 2) + '\n');
await writeFile('dist-cloudflare/release.json', JSON.stringify({ releaseId, runtimeVersion: runtime.version }) + '\n');
console.log('静态资源直达 Pages；API 使用 Worker，版本 ' + releaseId);
console.log('浏览器 Python 版已构建；执行在访问者设备，未启用服务端执行或账号登录。');
