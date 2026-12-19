// Fetch a small, pinned Pyodide distribution. Build/deploy never downloads dependencies.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const version = '314.0.7';
const root = `public/python/${version}`;
await mkdir(root, { recursive: true });
const manifestPath = 'deploy/browser-python-assets.json';
let manifest;
try { manifest = JSON.parse(await readFile(manifestPath, 'utf8')); } catch { manifest = { version, files: [] }; }
function download(url) {
  return execFileSync(process.platform === 'win32' ? 'curl.exe' : 'curl', ['--fail', '--silent', '--show-error', '--location', '--max-time', '120', url], { maxBuffer: 40 * 1024 * 1024 });
}
async function save(name, url, expected) {
  let bytes;
  try { bytes = await readFile(`${root}/${name}`); } catch { bytes = download(url); }
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const pinned = expected || manifest.files.find(x => x.name === name)?.sha256;
  if (pinned && pinned !== sha256) throw new Error(`Integrity mismatch: ${name}`);
  if (bytes.length > 25 * 1024 * 1024) throw new Error(`Pages file limit: ${name}`);
  await writeFile(`${root}/${name}`, bytes);
  const entry = { name, url, sha256, bytes: bytes.length };
  manifest.files = manifest.files.filter(x => x.name !== name).concat(entry);
  console.log(`${name}: ${(bytes.length / 1048576).toFixed(2)} MiB`);
  return bytes;
}
const base = `https://cdn.jsdelivr.net/pyodide/v${version}/full/`;
const lock = JSON.parse(await save('pyodide-lock.json', base + 'pyodide-lock.json'));
for (const name of ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip']) await save(name, base + name);
const selected = new Set();
async function packageFromDistribution(name) {
  if (selected.has(name)) return;
  const p = lock.packages[name];
  if (!p) throw new Error(`Missing Pyodide package ${name}`);
  selected.add(name);
  for (const dep of p.depends) await packageFromDistribution(dep);
  await save(p.file_name, base + p.file_name, p.sha256);
}
for (const name of ['numpy', 'pandas', 'requests', 'httpx', 'micropip', 'tzdata']) await packageFromDistribution(name);
const packageGroups = {
  plotting: ['matplotlib'],
  scipy: ['scipy'],
  sklearn: ['scikit-learn'],
  statistics: ['statsmodels'],
};
for (const names of Object.values(packageGroups)) {
  for (const name of names) await packageFromDistribution(name);
}
const wheels = [];
for (const [name, v] of Object.entries({ quantdash: '0.1.0', openpyxl: '3.1.5', 'et-xmlfile': '2.0.0', httpcore: '1.0.9', anyio: '4.12.1', sniffio: '1.3.1', h11: '0.16.0', 'typing-extensions': '4.15.0', tqdm: '4.67.1' })) {
  const existing = manifest.files.find(x => x.name.startsWith(name.replaceAll('-', '_') + '-') && x.url.includes('pythonhosted.org'));
  if (existing) { await save(existing.name, existing.url, existing.sha256); wheels.push(existing.name); continue; }
  const info = JSON.parse(download(`https://pypi.org/pypi/${name}/${v}/json`));
  const wheel = info.urls.find(x => x.filename.endsWith('none-any.whl'));
  if (!wheel) throw new Error(`No pure Python wheel: ${name}`);
  await save(wheel.filename, wheel.url, wheel.digests.sha256); wheels.push(wheel.filename);
}
manifest.packages = ['numpy', 'pandas', 'requests', 'httpx', 'micropip', 'tzdata'];
manifest.packageGroups = packageGroups;
manifest.preparedPackageGroups = Object.keys(packageGroups);
manifest.wheels = wheels;
manifest.files.sort((a, b) => a.name.localeCompare(b.name));
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`Runtime total: ${(manifest.files.reduce((s,x) => s+x.bytes,0)/1048576).toFixed(1)} MiB (cached after first download).`);
