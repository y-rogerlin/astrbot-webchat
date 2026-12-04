import { useEffect, useState } from 'react';

const EMPTY_FORM = {
  id: null,
  name: '',
  self_id: '',
  ws_url: '',
  access_token: '',
  user_id: '',
  user_name: '',
  bot_name: '',
};

function StatusDot({ online }) {
  return (
    <span
      className={[
        'inline-block h-1.5 w-1.5 rounded-full',
        online ? 'bg-[#3AC569]' : 'bg-[#C9C9CE] dark:bg-[#5A5A60]',
      ].join(' ')}
    />
  );
}

export default function SessionSheet({
  open,
  onClose,
  sessions,
  activeId,
  onActivate,
  onRefresh,
  onToast,
  firstRun = false,
}) {
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmId, setConfirmId] = useState(0);

  useEffect(() => {
    if (!open) {
      setForm(null);
      setError('');
      setConfirmId(0);
    }
  }, [open]);

  useEffect(() => {
    if (confirmId) {
      const timer = setTimeout(() => setConfirmId(0), 4000);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [confirmId]);

  if (!open) return null;

  const startCreate = () => {
    setError('');
    setForm({ ...EMPTY_FORM });
  };

  const startEdit = (session) => {
    setError('');
    setForm({
      id: session.id,
      name: session.name || '',
      self_id: String(session.self_id || ''),
      ws_url: session.ws_url || '',
      access_token: '',
      user_id: String(session.user_id || ''),
      user_name: session.user_name || '',
      bot_name: session.bot_name || '',
    });
  };

  const update = (key) => (event) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const submit = async () => {
    if (!form || busy) return;
    setBusy(true);
    setError('');
    const payload = {
      name: form.name,
      self_id: form.self_id,
      ws_url: form.ws_url,
      user_id: form.user_id,
      user_name: form.user_name,
      bot_name: form.bot_name,
    };
    if (form.access_token) payload.access_token = form.access_token;
    try {
      const response = await fetch(
        form.id ? `/api/sessions/${form.id}` : '/api/sessions',
        {
          method: form.id ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        setError(data.error || '保存失败');
        return;
      }
      setForm(null);
      onToast(form.id ? '会话已更新' : '会话已创建');
      onRefresh?.(data);
    } catch (err) {
      setError('保存失败，请检查网络');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    if (confirmId !== id) {
      setConfirmId(id);
      return;
    }
    setConfirmId(0);
    setBusy(true);
    try {
      const response = await fetch(`/api/sessions/${id}`, { method: 'DELETE' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        onToast(data.error || '删除失败');
        return;
      }
      onToast('会话已删除');
      onRefresh?.(data);
    } finally {
      setBusy(false);
    }
  };

  const inputClass =
    'h-10 w-full rounded-lg bg-[#F0F1F5] px-3 text-[14px] text-[#1F2329] outline-none placeholder:text-[#999] dark:bg-[#2C2C30] dark:text-[#F2F3F5]';

  return (
    <div
      className="app-overlay fixed inset-x-0 z-[75] flex items-end justify-center bg-black/30"
      onClick={firstRun ? undefined : onClose}
    >
      <div
        className="app-sheet w-full max-w-[480px] overflow-y-auto rounded-t-2xl border-t border-[#E5E5E5] bg-white px-4 pb-[calc(16px_+_var(--safe-bottom))] pt-2 dark:border-[#2C2C30] dark:bg-[#1F1F23]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-[#E5E5E5] dark:bg-[#3A3A3F]" />
        <div className="flex items-center justify-between pb-2">
          <h2 className="text-[16px] font-semibold text-[#1F2329] dark:text-[#F2F3F5]">
            {form ? (form.id ? '编辑会话' : '新建会话') : '会话'}
          </h2>
          {form ? (
            <button
              type="button"
              onClick={() => setForm(null)}
              className="text-[13px] text-[#12B7F5]"
            >
              返回列表
            </button>
          ) : firstRun ? null : (
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="grid h-8 w-8 place-items-center rounded-full text-[20px] text-[#999] hover:bg-[#F2F3F5] dark:hover:bg-[#2C2C30]"
            >
              ×
            </button>
          )}
        </div>

        {firstRun && !form ? (
          <p className="pb-3 text-[12px] leading-5 text-[#999] dark:text-[#888]">
            还没有任何会话。每个会话对应一套机器人连接：先填好 self_id 与反向
            WebSocket 地址，再开始聊天。
          </p>
        ) : null}

        {form ? (
          <div className="pb-4">
            <label className="mt-2 block text-[12px] text-[#666] dark:text-[#AAA]">
              会话名称
            </label>
            <input
              value={form.name}
              onChange={update('name')}
              maxLength={40}
              placeholder="例如：主号 / 测试号"
              className={inputClass + ' mt-1'}
            />
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] text-[#666] dark:text-[#AAA]">
                  self_id（机器人 QQ）
                </label>
                <input
                  value={form.self_id}
                  onChange={update('self_id')}
                  inputMode="numeric"
                  placeholder="10000"
                  className={inputClass + ' mt-1'}
                />
              </div>
              <div>
                <label className="block text-[12px] text-[#666] dark:text-[#AAA]">
                  对端 user_id
                </label>
                <input
                  value={form.user_id}
                  onChange={update('user_id')}
                  inputMode="numeric"
                  placeholder="10001"
                  className={inputClass + ' mt-1'}
                />
              </div>
            </div>
            <label className="mt-3 block text-[12px] text-[#666] dark:text-[#AAA]">
              反向 WebSocket 地址
            </label>
            <input
              value={form.ws_url}
              onChange={update('ws_url')}
              placeholder="ws://astrbot:6199/ws"
              className={inputClass + ' mt-1'}
            />
            <p className="mt-1 text-[11px] leading-4 text-[#999] dark:text-[#888]">
              同机部署填 <code>ws://astrbot:6199/ws</code>；跨网段填{' '}
              <code>ws://AstrBot主机IP:6199/ws</code>。
            </p>
            <label className="mt-3 block text-[12px] text-[#666] dark:text-[#AAA]">
              访问 token（留空表示不校验）
            </label>
            <input
              value={form.access_token}
              onChange={update('access_token')}
              placeholder={form.id ? '留空则保持不变' : '与 AstrBot 侧一致'}
              className={inputClass + ' mt-1'}
            />
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] text-[#666] dark:text-[#AAA]">
                  对端昵称
                </label>
                <input
                  value={form.user_name}
                  onChange={update('user_name')}
                  maxLength={40}
                  placeholder="网页用户"
                  className={inputClass + ' mt-1'}
                />
              </div>
              <div>
                <label className="block text-[12px] text-[#666] dark:text-[#AAA]">
                  机器人显示名
                </label>
                <input
                  value={form.bot_name}
                  onChange={update('bot_name')}
                  maxLength={20}
                  placeholder="AstrBot"
                  className={inputClass + ' mt-1'}
                />
              </div>
            </div>

            {error ? (
              <div className="mt-3 rounded-lg bg-[#FFF0F0] px-3 py-2 text-[12px] text-[#E5484D] dark:bg-[#3A2527]">
                {error}
              </div>
            ) : null}

            <button
              type="button"
              onClick={submit}
              disabled={busy}
              className="mt-4 h-10 w-full rounded-lg bg-[#12B7F5] text-[14px] font-medium text-white disabled:opacity-40 dark:bg-[#1296DB]"
            >
              {busy ? '保存中…' : form.id ? '保存修改' : '创建会话'}
            </button>
          </div>
        ) : (
          <div className="pb-2">
            {sessions.length === 0 ? (
              <div className="py-6 text-center text-[13px] text-[#999] dark:text-[#777]">
                暂无会话
              </div>
            ) : (
              sessions.map((session) => (
                <div
                  key={session.id}
                  className={[
                    'mb-2 rounded-xl border px-3 py-2.5',
                    session.id === activeId
                      ? 'border-[#12B7F5] bg-[#F2FBFF] dark:border-[#1296DB] dark:bg-[#1B2A33]'
                      : 'border-[#E5E5E5] dark:border-[#2C2C30]',
                  ].join(' ')}
                >
                  <button
                    type="button"
                    onClick={() => onActivate(session.id)}
                    className="block w-full text-left"
                  >
                    <div className="flex items-center gap-2">
                      <StatusDot online={session.upstream} />
                      <span className="truncate text-[14px] font-medium text-[#1F2329] dark:text-[#F2F3F5]">
                        {session.name}
                      </span>
                      {session.id === activeId ? (
                        <span className="rounded bg-[#12B7F5] px-1.5 py-0.5 text-[10px] text-white dark:bg-[#1296DB]">
                          当前
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 truncate text-[11px] text-[#999] dark:text-[#888]">
                      {session.bot_name || 'AstrBot'} · self_id {session.self_id} ·
                      user {session.user_id}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[#B0B0B5] dark:text-[#777]">
                      {session.ws_url}
                      {session.has_token ? '（token）' : ''}
                    </div>
                  </button>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => startEdit(session)}
                      className="rounded-md bg-[#F0F1F5] px-2.5 py-1 text-[11px] text-[#555] dark:bg-[#2C2C30] dark:text-[#CCC]"
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(session.id)}
                      disabled={busy}
                      className={[
                        'rounded-md px-2.5 py-1 text-[11px]',
                        confirmId === session.id
                          ? 'bg-[#E5484D] text-white'
                          : 'bg-[#FFF0F0] text-[#E5484D] dark:bg-[#3A2527]',
                      ].join(' ')}
                    >
                      {confirmId === session.id ? '确认删除？' : '删除'}
                    </button>
                  </div>
                </div>
              ))
            )}

            <button
              type="button"
              onClick={startCreate}
              className="mt-2 h-10 w-full rounded-lg border border-dashed border-[#C9C9CE] text-[13px] text-[#666] dark:border-[#3A3A3F] dark:text-[#AAA]"
            >
              + 新建会话
            </button>
            <p className="mt-3 text-[11px] leading-4 text-[#999] dark:text-[#888]">
              删除会话会同时删除它的聊天记录；删除后不可恢复。
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
