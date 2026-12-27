import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
const root = 'dist-cloudflare';
const routes = JSON.parse(await readFile(root + '/_routes.json', 'utf8'));
const security = JSON.parse(await readFile('deploy/security-headers.json', 'utf8'));
const headers = await readFile(root + '/_headers', 'utf8');
const release = JSON.parse(await readFile(root + '/release.json', 'utf8'));
const invokesWorker = path => routes.include.some(rule => rule.endsWith('*') ? path.startsWith(rule.slice(0, -1)) : path === rule)
  && !routes.exclude.some(rule => rule.endsWith('*') ? path.startsWith(rule.slice(0, -1)) : path === rule);
for (const path of ['/api/jobs','/api/auth/login','/api/browser-python/http','/api/diagnostics','/api/market/http','/healthz','/readyz']) assert.equal(invokesWorker(path), true, path);
for (const path of ['/','/index.html','/assets/index-test.js','/python/314.0.7/pyodide.asm.wasm']) assert.equal(invokesWorker(path), false, path);
for (const [key,value] of Object.entries(security)) assert.ok(headers.includes('  ' + key + ': ' + value), key);
assert.ok(headers.includes('wasm-unsafe-eval'));
assert.ok(headers.includes('Cache-Control: public, max-age=31536000, immutable'));
assert.ok(headers.includes('X-QuantDash-Handler: static'));
const worker = await readFile(root + '/_worker.js', 'utf8');
assert.ok(worker.includes(release.releaseId));
const jsName = (await readdir(root + '/assets')).find(name => /^index-.*\.js$/.test(name));
assert.ok((await readFile(root + '/assets/' + jsName, 'utf8')).includes(release.releaseId));
console.log('Artifact routing, static security headers, immutable caching and frontend/API release versions: passed (' + release.releaseId + ').');
for (const path of ['/api/subscriptions/list','/api/admin/login','/api/admin/dashboard']) assert.ok(invokesWorker(path));
for (const path of ['/admin/index.html','/admin/admin.js','/admin/admin.css']) {
  assert.equal(invokesWorker(path), false);
  const content = await readFile(root + path, 'utf8');
  assert.ok(content.length > 0 && !/LAB_MASTER|LAB_ADMIN_HASH|RECAP_API_KEY|lab-event/.test(content));
}
const review = await readFile(root + '/review/index.html', 'utf8');
assert.ok(review.includes('合成教学样例') && review.includes('id="sec17"') && review.includes('id="schedule"'));
assert.ok(!review.includes('<script>'));
for (const name of ['index.html', 'lookup.js', 'review.js', 'review.css', 'sample.html.txt', 'sample.md']) {
  const resource = '/review/' + name;
  assert.equal(invokesWorker(resource), false);
  assert.ok((await readFile(root + resource)).length);
}
