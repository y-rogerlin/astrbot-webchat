import { useState } from 'react';

export default function Login({ onLogin }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError('');
    try {
      await onLogin(password);
      setPassword('');
    } catch (err) {
      setError(err?.message || '登录失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-[#F2F3F5] px-6 dark:bg-[#1B1B1F]">
      <div className="w-full max-w-[340px] rounded-2xl border border-[#E5E5E5] bg-white p-6 dark:border-[#2C2C30] dark:bg-[#1F1F23]">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#12B7F5] text-[26px] font-bold text-white dark:bg-[#1296DB]">
          A
        </div>
        <h1 className="mt-4 text-center text-[20px] font-semibold text-[#1F2329] dark:text-[#F2F3F5]">
          AstrBot
        </h1>
        <p className="mt-1 text-center text-[12px] text-[#999]">网页聊天</p>

        <form onSubmit={submit}>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="访问密码"
            autoFocus
            autoComplete="current-password"
            className="mt-6 h-11 w-full rounded-lg bg-[#F2F3F5] px-3 text-[14px] text-[#1F2329] outline-none placeholder:text-[#999] dark:bg-[#2C2C30] dark:text-[#F2F3F5]"
          />
          <button
            type="submit"
            disabled={busy || !password}
            className="mt-3 h-11 w-full rounded-lg bg-[#12B7F5] text-[14px] font-medium text-white disabled:opacity-40 dark:bg-[#1296DB]"
          >
            {busy ? '登录中…' : '进入'}
          </button>
          <div className="mt-2 min-h-[18px] text-center text-[12px] text-[#E5484D]">
            {error}
          </div>
        </form>
      </div>
    </div>
  );
}
