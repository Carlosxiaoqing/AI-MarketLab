import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { hashPassword, readUsers } from './auth.ts';
const [action, username] = process.argv.slice(2);
const file = path.resolve(process.env.USERS_FILE || 'data/users.json');
if (!['add', 'remove', 'list'].includes(action) || (action !== 'list' && !/^[a-zA-Z0-9_-]{3,32}$/.test(username || ''))) {
  console.error('用法: npm run user -- add|remove <username>，或 npm run user -- list。add 自动生成密码，重复添加重置密码并撤销旧会话。');
  process.exitCode = 1;
} else {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const lock = await fs.open(file + '.lock', 'wx', 0o600);
  try {
    let users = await readUsers(file);
    if (action === 'list') console.log(users.map((u) => u.username).join('\n') || '暂无账户');
    else {
      users = users.filter((u) => u.username !== username);
      let password = '';
      if (action === 'add') {
        if (users.length >= 100) throw new Error('试运行最多 100 个邀请账户');
        password = randomBytes(18).toString('base64url');
        const salt = randomBytes(16).toString('hex');
        users.push({ username, salt, hash: await hashPassword(password, salt), revision: randomBytes(16).toString('hex') });
      }
      const temporary = file + '.' + randomBytes(8).toString('hex') + '.tmp';
      await fs.writeFile(temporary, JSON.stringify(users, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
      await fs.rename(temporary, file);
      console.log(action === 'add' ? '账户: ' + username + '\n初始密码（仅本次显示）: ' + password
        + '\n请通过私密渠道交给朋友。' : '已移除账户: ' + username);
    }
  } finally { await lock.close(); await fs.unlink(file + '.lock'); }
}
