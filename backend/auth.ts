import { createHash, createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Request, Response } from 'express';
import { HttpError, RateLimiter } from './common.ts';
const scrypt = promisify(scryptCallback);
export interface UserRecord { username: string; salt: string; hash: string; revision: string }
interface Ticket { u: string; rev: string; exp: number; csrf: string }
const usernamePattern = /^[a-zA-Z0-9_-]{3,32}$/;
export async function hashPassword(password: string, salt: string): Promise<string> {
  return (await scrypt(password, salt, 64) as Buffer).toString('hex');
}
export async function readUsers(file: string): Promise<UserRecord[]> {
  try {
    if ((await fs.stat(file)).size > 256 * 1024) throw new Error('Invalid user file');
    const users = JSON.parse(await fs.readFile(file, 'utf8'));
    if (!Array.isArray(users) || users.length > 100 || users.some((u) =>
      !usernamePattern.test(u.username) || !/^[a-f0-9]{32}$/.test(u.salt)
      || !/^[a-f0-9]{128}$/.test(u.hash) || !/^[a-f0-9]{32}$/.test(u.revision))) throw new Error('Invalid user file');
    return users;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}
function constantEqual(left: string, right: string): boolean {
  const a = Buffer.from(left), b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
export class Auth {
  readonly cookieName: string;
  private loginLimit = new RateLimiter(40, 15 * 60000);
  private accountLoginLimit = new RateLimiter(8, 15 * 60000);
  private busy = 0;
  private revoked = new Map<string, number>();
  constructor(private options: { production: boolean; origin: string; secret: string; usersFile: string }) {
    this.cookieName = options.production ? '__Host-qd_session' : 'qd_session';
  }
  private revocationPath(raw: string, exp: number) {
    return path.join(path.dirname(this.options.usersFile), 'revoked', String(exp) + '-' + createHash('sha256').update(raw).digest('hex'));
  }
  private signature(text: string) { return createHmac('sha256', this.options.secret).update(text).digest('base64url'); }
  private rawCookie(req: Request): string {
    return (req.headers.cookie || '').split(';').map((v) => v.trim())
      .find((v) => v.startsWith(this.cookieName + '='))?.slice(this.cookieName.length + 1) || '';
  }
  private cookie(res: Response, value: string, maxAge: number) {
    res.cookie(this.cookieName, value, { httpOnly: true, secure: this.options.production, sameSite: 'strict', path: '/', maxAge });
  }
  checkOrigin(req: Request) {
    if (req.headers['x-quantdash-client'] !== 'web' || req.headers['sec-fetch-site'] === 'cross-site'
      || (req.headers.origin && req.headers.origin !== this.options.origin)
      || (this.options.production && req.headers.origin !== this.options.origin)) throw new HttpError(403, '请求来源未通过校验。');
  }
  async session(req: Request): Promise<Ticket | null> {
    const raw = this.rawCookie(req);
    for (const [key, exp] of this.revoked) if (exp <= Date.now()) this.revoked.delete(key);
    if (!raw || raw.length > 2048 || this.revoked.has(raw)) return null;
    const parts = raw.split('.');
    if (parts.length !== 2 || !constantEqual(parts[1], this.signature(parts[0]))) return null;
    try {
      const ticket = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as Ticket;
      if (!usernamePattern.test(ticket.u) || !Number.isFinite(ticket.exp) || ticket.exp <= Date.now()
        || !/^[a-f0-9]{64}$/.test(ticket.csrf)) return null;
      try { await fs.access(this.revocationPath(raw,ticket.exp)); return null; }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return null; }
      const user = (await readUsers(this.options.usersFile)).find((u) => u.username === ticket.u);
      return user?.revision === ticket.rev ? ticket : null;
    } catch { return null; }
  }
  async require(req: Request, mutate = false): Promise<Ticket> {
    const ticket = await this.session(req);
    if (!ticket) throw new HttpError(401, '请先登录朋友账户，再运行 Python。');
    if (mutate) {
      this.checkOrigin(req);
      if (!constantEqual(String(req.headers['x-csrf-token'] || ''), ticket.csrf)) throw new HttpError(403, '登录校验已过期，请重新登录。');
    }
    return ticket;
  }
  async login(req: Request, res: Response) {
    this.checkOrigin(req);
    if (!this.loginLimit.take(req.ip || 'unknown') || this.busy >= 4) throw new HttpError(429, '登录尝试过多，请稍后再试。');
    const username = req.body?.username, password = req.body?.password;
    if (typeof username !== 'string' || !usernamePattern.test(username)
      || typeof password !== 'string' || password.length < 12 || password.length > 256) throw new HttpError(401, '账户或密码不正确。');
    if (!this.accountLoginLimit.take(username)) throw new HttpError(429, '此账户登录尝试过多，请稍后再试。');
    this.busy++;
    try {
      const user = (await readUsers(this.options.usersFile)).find((u) => u.username === username);
      const actual = await hashPassword(password, user?.salt || '00000000000000000000000000000000');
      if (!user || !constantEqual(actual, user.hash)) throw new HttpError(401, '账户或密码不正确。');
      const ttl = 8 * 60 * 60000;
      const ticket: Ticket = { u: username, rev: user.revision, exp: Date.now() + ttl, csrf: randomBytes(32).toString('hex') };
      const encoded = Buffer.from(JSON.stringify(ticket)).toString('base64url');
      this.cookie(res, encoded + '.' + this.signature(encoded), ttl);
      res.json({ user: username, csrf: ticket.csrf });
    } finally { this.busy--; }
  }
  async logout(req: Request, res: Response) {
    const ticket = await this.require(req, true);
    if (this.revoked.size >= 10000) throw new HttpError(503, '服务繁忙，请稍后退出登录。');
    const directory = path.dirname(this.revocationPath(this.rawCookie(req),ticket.exp));
    await fs.mkdir(directory,{ recursive:true, mode:0o700 });
    let count = 0;
    for (const file of await fs.readdir(directory)) {
      if (!/^\d+-[a-f0-9]{64}$/.test(file)) continue;
      if (Number(file.split('-')[0]) <= Date.now()) await fs.unlink(path.join(directory,file)).catch(() => {});
      else count++;
    }
    if (count >= 10000) throw new HttpError(503,'会话服务繁忙，请稍后再试。');
    await fs.writeFile(this.revocationPath(this.rawCookie(req),ticket.exp),'',{ mode:0o600 });
    this.revoked.set(this.rawCookie(req), ticket.exp);
    this.cookie(res, '', 0); res.json({ user: null });
  }
}
