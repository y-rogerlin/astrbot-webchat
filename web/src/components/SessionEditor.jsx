import { useEffect, useRef, useState } from 'react';
import Avatar from './Avatar';
import { apiFetch } from '../lib/secure';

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

export default function SessionEditor({ open, session, onClose, onSaved, onToast }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [overrides, setOverrides] = useState({ bot: null, user: null });
  const fileRef = useRef(null);
  const slotRef = useRef('bot');

  // Depend on the session id only: refreshing the session object (e.g. after an
  // avatar upload) must not wipe text the user is still editing.
  useEffect(() => {
    if (!open) return;
    setError('');
    setBusy(false);
    setConfirmDelete(false);
    setOverrides({ bot: null, user: null });
    if (session) {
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
    } else {
      setForm({ ...EMPTY_FORM });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, session?.id]);

  if (!open) return null;

  const update = (key) => (event) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const submit = async () => {
    if (busy) return;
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
      const response = await apiFetch(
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
      onToast(form.id ? '会话已更新' : '会话已创建');
      onSaved?.(data);
      onClose?.();
    } catch (err) {
      setError('保存失败，请检查网络');
    } finally {
      setBusy(false);
    }
  };

  const uploadAvatar = async (file, slot = 'bot') => {
    if (!file || !form.id) return;
    const body = new FormData();
    body.append('file', file, file.name || 'image');
    setBusy(true);
    try {
      const response = await apiFetch(
        `/api/sessions/${form.id}/avatar?slot=${slot}`,
        {
          method: 'POST',
          body,
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        onToast(data.error || '上传失败');
        return;
      }
      const updated = (data.sessions || []).find((item) => item.id === form.id);
      const field = slot === 'user' ? 'user_avatar' : 'avatar';
      setOverrides((prev) => ({
        ...prev,
        [slot]:
          updated && updated[field] ? `${updated[field]}?v=${Date.now()}` : null,
      }));
      onToast('头像已更新');
      onSaved?.(data);
    } finally {
      setBusy(false);
    }
  };

  const resetAvatar = async (slot = 'bot') => {
    if (!form.id) return;
    setBusy(true);
    try {
      const response = await apiFetch(
        `/api/sessions/${form.id}/avatar/reset?slot=${slot}`,
        { method: 'POST' }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        onToast(data.error || '操作失败');
        return;
      }
      setOverrides((prev) => ({ ...prev, [slot]: null }));
      onToast('已改用全局头像');
      onSaved?.(data);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!form.id) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    try {
      const response = await apiFetch(`/api/sessions/${form.id}`, { method: 'DELETE' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        onToast(data.error || '删除失败');
        return;
      }
      onToast('会话已删除');
      onSaved?.(data);
      onClose?.();
    } finally {
      setBusy(false);
    }
  };

  const inputClass =
    'h-10 w-full rounded-lg bg-[#F0F1F5] px-3 text-[14px] text-[#1F2329] outline-none placeholder:text-[#999] dark:bg-[#2C2C30] dark:text-[#F2F3F5]';
  const avatarFor = (slot) => {
    if (overrides[slot]) return overrides[slot];
    if (!session) return null;
    return (slot === 'user' ? session.user_avatar : session.avatar) || null;
  };

  return (
    <div
      className="app-overlay fixed inset-x-0 z-[75] flex items-end justify-center bg-black/30"
      onClick={onClose}
    >
      <div
        className="app-sheet w-full max-w-[480px] overflow-y-auto rounded-t-2xl border-t border-[#E5E5E5] bg-white px-4 pb-[calc(16px_+_var(--safe-bottom))] pt-2 dark:border-[#2C2C30] dark:bg-[#1F1F23]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-[#E5E5E5] dark:bg-[#3A3A3F]" />
        <div className="flex items-center justify-between pb-2">
          <h2 className="text-[16px] font-semibold text-[#1F2329] dark:text-[#F2F3F5]">
            {form.id ? '本会话设置' : '新建会话'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="grid h-8 w-8 place-items-center rounded-full text-[20px] text-[#999] hover:bg-[#F2F3F5] dark:hover:bg-[#2C2C30]"
          >
            ×
          </button>
        </div>

        {form.id ? (
          <div className="pb-2">
            <div className="flex items-center gap-3 py-2">
              <Avatar
                url={avatarFor('bot')}
                fallback={(form.bot_name || '机').slice(0, 1)}
                tone="bot"
                size="lg"
              />
              <div>
                <div className="text-[12px] text-[#666] dark:text-[#AAA]">机器人头像</div>
                <div className="mt-1 flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      slotRef.current = 'bot';
                      fileRef.current?.click();
                    }}
                    disabled={busy}
                    className="rounded-md bg-[#F0F1F5] px-3 py-1.5 text-[12px] text-[#555] disabled:opacity-40 dark:bg-[#2C2C30] dark:text-[#CCC]"
                  >
                    更换
                  </button>
                  <button
                    type="button"
                    onClick={() => resetAvatar('bot')}
                    disabled={busy || !session?.avatar}
                    className="rounded-md bg-[#F0F1F5] px-3 py-1.5 text-[12px] text-[#555] disabled:opacity-40 dark:bg-[#2C2C30] dark:text-[#CCC]"
                  >
                    用全局默认
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 py-2">
              <Avatar url={avatarFor('user')} fallback="我" tone="user" size="lg" />
              <div>
                <div className="text-[12px] text-[#666] dark:text-[#AAA]">我的头像</div>
                <div className="mt-1 flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      slotRef.current = 'user';
                      fileRef.current?.click();
                    }}
                    disabled={busy}
                    className="rounded-md bg-[#F0F1F5] px-3 py-1.5 text-[12px] text-[#555] disabled:opacity-40 dark:bg-[#2C2C30] dark:text-[#CCC]"
                  >
                    更换
                  </button>
                  <button
                    type="button"
                    onClick={() => resetAvatar('user')}
                    disabled={busy || !session?.user_avatar}
                    className="rounded-md bg-[#F0F1F5] px-3 py-1.5 text-[12px] text-[#555] disabled:opacity-40 dark:bg-[#2C2C30] dark:text-[#CCC]"
                  >
                    用全局默认
                  </button>
                </div>
              </div>
            </div>

            <div className="text-[11px] text-[#999] dark:text-[#888]">
              不设置时使用「设置 → 外观」里的全局头像
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp,image/bmp"
              hidden
              onChange={(event) => {
                uploadAvatar(event.target.files?.[0], slotRef.current);
                event.target.value = '';
              }}
            />
          </div>
        ) : null}

        <label className="mt-2 block text-[12px] text-[#666] dark:text-[#AAA]">会话名称</label>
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
              self_id（机器人）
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
            <label className="block text-[12px] text-[#666] dark:text-[#AAA]">对端 user_id</label>
            <input
              value={form.user_id}
              onChange={update('user_id')}
              inputMode="numeric"
              placeholder="10001"
              className={inputClass + ' mt-1'}
            />
          </div>
        </div>
        <p className="mt-1 text-[11px] leading-4 text-[#999] dark:text-[#888]">
          self_id 与 user_id 请到 AstrBot 的历史对话里查看。
        </p>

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
          <code>ws://服务端主机IP:6199/ws</code>。
        </p>

        <label className="mt-3 block text-[12px] text-[#666] dark:text-[#AAA]">
          访问 token（留空表示不校验）
        </label>
        <input
          value={form.access_token}
          onChange={update('access_token')}
          placeholder={form.id ? '留空则保持不变' : '与服务端一致'}
          className={inputClass + ' mt-1'}
        />

        <div className="mt-3 grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] text-[#666] dark:text-[#AAA]">对端昵称</label>
            <input
              value={form.user_name}
              onChange={update('user_name')}
              maxLength={40}
              placeholder="网页用户"
              className={inputClass + ' mt-1'}
            />
          </div>
          <div>
            <label className="block text-[12px] text-[#666] dark:text-[#AAA]">机器人显示名</label>
            <input
              value={form.bot_name}
              onChange={update('bot_name')}
              maxLength={20}
              placeholder="机器人"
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

        {form.id ? (
          <button
            type="button"
            onClick={remove}
            disabled={busy}
            className={[
              'mt-2 h-10 w-full rounded-lg text-[13px] font-medium',
              confirmDelete
                ? 'bg-[#E5484D] text-white'
                : 'bg-[#FFF0F0] text-[#E5484D] dark:bg-[#3A2527]',
            ].join(' ')}
          >
            {confirmDelete ? '再点一次确认删除（含聊天记录）' : '删除会话'}
          </button>
        ) : null}
      </div>
    </div>
  );
}
