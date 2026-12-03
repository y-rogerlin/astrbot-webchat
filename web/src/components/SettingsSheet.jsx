import { useEffect, useRef, useState } from 'react';
import Avatar from './Avatar';

function Section({ children }) {
  return <div className="border-b border-[#E5E5E5] py-4 last:border-b-0 dark:border-[#2C2C30]">{children}</div>;
}

function SmallButton({ children, onClick, ghost = false, disabled = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={[
        'h-8 rounded-md px-3 text-[12px] font-medium disabled:opacity-40',
        ghost
          ? 'bg-[#F0F1F5] text-[#555] dark:bg-[#2C2C30] dark:text-[#CCC]'
          : 'bg-[#12B7F5] text-white dark:bg-[#1296DB]',
      ].join(' ')}
    >
      {children}
    </button>
  );
}

export default function SettingsSheet({
  open,
  onClose,
  theme,
  botName,
  dark,
  onToggleDark,
  onTheme,
  onLogout,
  onToast,
}) {
  const [name, setName] = useState(botName || '');
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const slotRef = useRef(null);

  useEffect(() => {
    if (open) setName(botName || '');
  }, [open, botName]);

  if (!open) return null;

  const saveName = async () => {
    const value = name.trim();
    if (!value) {
      onToast('名称不能为空');
      return;
    }
    setSaving(true);
    try {
      const response = await fetch('/api/theme/bot_name', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: value }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.ok) {
        onTheme(data.theme);
        onToast('名称已更新');
      } else {
        onToast(data.error || '保存失败');
      }
    } catch (error) {
      onToast('保存失败，请重试');
    } finally {
      setSaving(false);
    }
  };

  const chooseFile = (slot) => {
    slotRef.current = slot;
    if (fileRef.current) {
      fileRef.current.value = '';
      fileRef.current.click();
    }
  };

  const uploadFile = async (file, slot) => {
    const form = new FormData();
    form.append('file', file, file.name || 'image');
    setBusy(true);
    try {
      const response = await fetch('/api/theme/upload?slot=' + encodeURIComponent(slot), {
        method: 'POST',
        body: form,
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.ok) {
        onTheme(data.theme);
        onToast('已更新');
      } else {
        onToast(data.error || '上传失败');
      }
    } catch (error) {
      onToast('上传失败，请重试');
    } finally {
      setBusy(false);
    }
  };

  const resetTheme = async (slot) => {
    setBusy(true);
    try {
      const response = await fetch('/api/theme/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slot }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.ok) {
        onTheme(data.theme);
        onToast('已恢复默认');
      } else {
        onToast(data.error || '操作失败');
      }
    } catch (error) {
      onToast('操作失败，请重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="app-overlay fixed inset-x-0 z-40 flex items-end justify-center bg-black/30"
      onClick={onClose}
    >
      <div
        className="app-sheet w-full max-w-[480px] overflow-y-auto rounded-t-2xl border-t border-[#E5E5E5] bg-white px-4 pb-[calc(16px_+_var(--safe-bottom))] pt-2 dark:border-[#2C2C30] dark:bg-[#1F1F23]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-[#E5E5E5] dark:bg-[#3A3A3F]" />
        <div className="flex items-center justify-between pb-2">
          <h2 className="text-[16px] font-semibold text-[#1F2329] dark:text-[#F2F3F5]">设置</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="grid h-8 w-8 place-items-center rounded-full text-[20px] text-[#999] hover:bg-[#F2F3F5] dark:hover:bg-[#2C2C30]"
          >
            ×
          </button>
        </div>

        <Section>
          <div className="mb-2 text-[12px] text-[#666] dark:text-[#AAA]">机器人名称</div>
          <div className="flex gap-2">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={20}
              className="h-9 min-w-0 flex-1 rounded-lg bg-[#F0F1F5] px-3 text-[14px] text-[#1F2329] outline-none placeholder:text-[#999] dark:bg-[#2C2C30] dark:text-[#F2F3F5]"
              placeholder="AstrBot"
            />
            <SmallButton onClick={saveName} disabled={saving}>
              {saving ? '保存中' : '保存'}
            </SmallButton>
          </div>
        </Section>

        <Section>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[14px] text-[#1F2329] dark:text-[#F2F3F5]">深色模式</div>
              <div className="mt-0.5 text-[11px] text-[#999]">仅当前浏览器</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={dark}
              onClick={onToggleDark}
              className={[
                'relative h-6 w-11 rounded-full transition-colors',
                dark ? 'bg-[#12B7F5] dark:bg-[#1296DB]' : 'bg-[#E5E5E5] dark:bg-[#3A3A3F]',
              ].join(' ')}
            >
              <span
                className={[
                  'absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform',
                  dark ? 'translate-x-5' : 'translate-x-0.5',
                ].join(' ')}
              />
            </button>
          </div>
        </Section>

        <Section>
          <div className="mb-2 text-[12px] text-[#666] dark:text-[#AAA]">聊天背景</div>
          <div
            className="h-24 w-full rounded-lg border border-[#E5E5E5] bg-[#F2F3F5] bg-cover bg-center dark:border-[#2C2C30] dark:bg-[#2C2C30]"
            style={
              theme.background
                ? { backgroundImage: 'url(' + theme.background + ')' }
                : undefined
            }
          />
          <div className="mt-2 flex gap-2">
            <SmallButton onClick={() => chooseFile('background')} disabled={busy}>
              上传背景
            </SmallButton>
            <SmallButton ghost onClick={() => resetTheme('background')} disabled={busy || !theme.background}>
              恢复默认
            </SmallButton>
          </div>
        </Section>

        <Section>
          <div className="mb-2 text-[12px] text-[#666] dark:text-[#AAA]">头像</div>
          <div className="flex gap-8 px-1">
            <div className="flex flex-col items-center gap-2">
              <Avatar url={theme.bot_avatar} fallback="A" tone="bot" size="lg" />
              <span className="text-[12px] text-[#666] dark:text-[#AAA]">机器人</span>
              <div className="flex gap-2">
                <SmallButton onClick={() => chooseFile('bot_avatar')} disabled={busy}>
                  更换
                </SmallButton>
                <SmallButton ghost onClick={() => resetTheme('bot_avatar')} disabled={busy || !theme.bot_avatar}>
                  默认
                </SmallButton>
              </div>
            </div>
            <div className="flex flex-col items-center gap-2">
              <Avatar url={theme.user_avatar} fallback="我" tone="user" size="lg" />
              <span className="text-[12px] text-[#666] dark:text-[#AAA]">我</span>
              <div className="flex gap-2">
                <SmallButton onClick={() => chooseFile('user_avatar')} disabled={busy}>
                  更换
                </SmallButton>
                <SmallButton ghost onClick={() => resetTheme('user_avatar')} disabled={busy || !theme.user_avatar}>
                  默认
                </SmallButton>
              </div>
            </div>
          </div>
        </Section>

        <div className="pt-4">
          <button
            type="button"
            onClick={onLogout}
            className="h-10 w-full rounded-lg text-[14px] font-medium text-[#E5484D] hover:bg-[#FFF0F0] dark:hover:bg-[#3A2527]"
          >
            退出登录
          </button>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp,image/bmp"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            const slot = slotRef.current;
            slotRef.current = null;
            event.target.value = '';
            if (file && slot) uploadFile(file, slot);
          }}
        />
      </div>
    </div>
  );
}
