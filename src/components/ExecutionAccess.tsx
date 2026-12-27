import React, { useEffect, useState } from 'react';
import { getExecutionSession, loginExecution, logoutExecution, type ExecutionSession } from '../services/pythonRunnerService';
interface Props { busy: boolean; onSession: (session: ExecutionSession) => void }
export function ExecutionAccess({ busy, onSession }: Props) {
  const [session,setSession] = useState<ExecutionSession>({ user:null });
  const [username,setUsername] = useState(''), [password,setPassword] = useState('');
  const [message,setMessage] = useState(''), [loading,setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    getExecutionSession().then((s) => { if (alive) { setSession(s); onSession(s); } })
      .catch(() => { if (alive) setMessage('登录服务暂不可用，请稍后重试。'); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  },[onSession]);
  useEffect(() => {
    const expire = () => { const s = { user:null }; setSession(s); onSession(s); setMessage('登录已过期，请重新登录。'); };
    window.addEventListener('quantdash:session-expired',expire);
    return () => window.removeEventListener('quantdash:session-expired',expire);
  },[onSession]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setLoading(true); setMessage('');
    try { const s = await loginExecution(username,password); setSession(s); onSession(s); }
    catch (e) { setMessage(e instanceof Error ? e.message : '登录失败。'); }
    finally { setPassword(''); setLoading(false); }
  };
  const logout = async () => {
    setLoading(true); setMessage('');
    try { await logoutExecution(); const s = { user:null }; setSession(s); onSession(s); }
    catch (e) { setMessage(e instanceof Error ? e.message : '退出失败。'); }
    finally { setLoading(false); }
  };
  return (
    <section className="py-panel py-access">
      {session.user ? (
        <div className="py-row">
          <strong>已登录 · {session.user}</strong>
          <p>每个账户同时运行或排队 1 个任务，全站并发 2 个。</p>
          <button type="button" disabled={loading || busy} onClick={() => void logout()}>退出登录</button>
        </div>
      ) : (
        <form onSubmit={(e) => void submit(e)}>
          <h2>在线运行需使用邀请账户</h2>
          <label>
            运行账户
            <input aria-label="运行账户" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)}
              maxLength={32} required pattern="[a-zA-Z0-9_-]{3,32}" placeholder="账户" />
          </label>
          <label>
            运行账户密码
            <input aria-label="运行账户密码" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
              minLength={12} maxLength={256} required placeholder="密码" />
          </label>
          <button type="submit" disabled={loading || busy} className="py-primary">{loading ? '请稍候…' : '登录'}</button>
          <p>仅限邀请使用，暂无公开注册。请联系网站管理员获取账号和密码。</p>
        </form>
      )}
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
