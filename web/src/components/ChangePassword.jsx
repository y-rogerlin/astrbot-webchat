import { useState } from 'react';

export default function ChangePassword({ username, onSubmit, onCancel }) {
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (next !== confirm) {
      setError('两次输入的新密码不一致');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit(next);
    } catch (err) {
      setError(err?.message || '修改失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-1 overflow-y-auto bg-[#F2F3F5] px-6 dark:bg-[#1B1B1F]">
      <div className="m-auto w-full max-w-[340px] rounded-2xl border border-[#E5E5E5] bg-white p-6 dark:border-[#2C2C30] dark:bg-[#1F1F23]">
        <h1 className="text-center text-[18px] font-semibold text-[#1F2329] dark:text-[#F2F3F5]">
          设置新密码
        </h1>
        <p className="mt-1 text-center text-[12px] leading-5 text-[#999] dark:text-[#888]">
          {username} 正在使用初始密码登录，先改一个自己的密码
        </p>

        <form onSubmit={submit}>
          <input
            type="password"
            value={next}
            onChange={(event) => setNext(event.target.value)}
            placeholder="新密码（至少 8 位，含字母和数字）"
            autoComplete="new-password"
            className="mt-5 h-11 w-full rounded-lg bg-[#F2F3F5] px-3 text-[14px] text-[#1F2329] outline-none placeholder:text-[#999] dark:bg-[#2C2C30] dark:text-[#F2F3F5]"
          />
          <input
            type="password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            placeholder="再输一次新密码"
            autoComplete="new-password"
            className="mt-3 h-11 w-full rounded-lg bg-[#F2F3F5] px-3 text-[14px] text-[#1F2329] outline-none placeholder:text-[#999] dark:bg-[#2C2C30] dark:text-[#F2F3F5]"
          />
          <button
            type="submit"
            disabled={busy || !next || !confirm}
            className="mt-3 h-11 w-full rounded-lg bg-[#12B7F5] text-[14px] font-medium text-white disabled:opacity-40 dark:bg-[#1296DB]"
          >
            {busy ? '保存中…' : '保存并进入'}
          </button>
          <div className="mt-2 min-h-[18px] text-center text-[12px] text-[#E5484D]">
            {error}
          </div>
        </form>

        <button
          type="button"
          onClick={onCancel}
          className="mt-1 w-full text-center text-[12px] text-[#999] hover:text-[#666] dark:text-[#888]"
        >
          退出登录
        </button>
      </div>
    </div>
  );
}
