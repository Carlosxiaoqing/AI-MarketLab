import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
const [host, email] = process.argv.slice(2);
if (!host || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host)
  || !email || !/^[^\s@=\r\n]+@[^\s@=\r\n]+\.[^\s@=\r\n]+$/.test(email)) {
  console.error('用法: node scripts/init-env.mjs www.example.com you@example.com');
  process.exitCode = 1;
} else {
  const data = ['SITE_HOST='+host.toLowerCase(), 'APP_ORIGIN=https://'+host.toLowerCase(), 'ACME_EMAIL='+email,
    'SESSION_SECRET='+randomBytes(48).toString('hex'), 'WORKER_TOKEN='+randomBytes(48).toString('hex'),
    'WORKER_URL=http://worker:7000', 'USERS_FILE=/app/data/users.json', 'ICP_RECORD=', ''].join('\n');
  await writeFile('.env.production', data, { flag:'wx', mode:0o600 });
  console.log('已创建 .env.production；请填入真实备案号，勿提交或分享此文件。已有文件不会被覆盖。');
}
