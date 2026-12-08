import { useEffect, useRef, useState } from 'react';
import Avatar from './Avatar';
import PageHeader from './PageHeader';
import { apiFetch } from '../lib/secure';

function Section({ title, hint, children }) {
  return (
    <section className="rounded-xl border border-[#E5E5E5] bg-white p-4 dark:border-[#2C2C30] dark:bg-[#1F1F23] lg:p-5">
      <h2 className="text-[15px] font-semibold text-[#1F2329] dark:text-[#F2F3F5]">
        {title}
      </h2>
      {hint ? (
        <p className="mt-1 text-[11px] leading-4 text-[#999] dark:text-[#888]">{hint}</p>
      ) : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function SmallButton({ children, onClick, disabled, ghost = false }) {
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

export default function SettingsPage({
  theme,
  dark,
  version,
  onToggleDark,
  onTheme,
  onToast,
  onLogout,
  onOpenMenu,
}) {
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [changing, setChanging] = useState(false);
  const [appAsset, setAppAsset] = useState('');
  const [assetMismatch, setAssetMismatch] = useState(false);
  const [diag, setDiag] = useState(null);
  const [e2e, setE2e] = useState(null);
  const [appVersion, setAppVersion] = useState('');
  const fileRef = useRef(null);
  const slotRef = useRef(null);

  // Inside the Android shell the UI is bundled in the APK; warn when the
  // bundled build is older than the one the server is serving.
  useEffect(() => {
    fetch('/api/crypto', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data) => setE2e(Boolean(data.required)))
      .catch(() => {});
    const shell = typeof window !== 'undefined' ? window.AstrBotApp : null;
    if (shell && typeof shell.getAppVersion === 'function') {
      try {
        setAppVersion(String(shell.getAppVersion() || ''));
      } catch (error) {
        /* ignore */
      }
    }
  }, []);

  const toggleE2e = async () => {
    if (e2e === null) return;
    const target = !e2e;
    setE2e(target);
    try {
      const response = await apiFetch('/api/security', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ e2e: target }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        setE2e(!target);
        onToast(data.error || '设置失败');
        return;
      }
      onToast(target ? '已开启加密，页面即将重新加载' : '已关闭加密，页面即将重新加载');
      setTimeout(() => window.location.reload(), 700);
    } catch (error) {
      setE2e(!target);
      onToast('设置失败，请检查网络');
    }
  };

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.AstrBotApp : null;
    if (!bridge || typeof bridge.getAssetVersion !== 'function') return;
    let value = '';
    try {
      value = String(bridge.getAssetVersion() || '');
    } catch (error) {
      value = '';
    }
    if (!value) return;
    setAppAsset(value);
    try {
      const nativeDiag =
        typeof bridge.getDiagnostics === 'function'
          ? JSON.parse(bridge.getDiagnostics() || '{}')
          : {};
      const boot = (typeof window !== 'undefined' && window.__wcBoot) || {};
      setDiag({ ...nativeDiag, ...boot });
    } catch (error) {
      /* diagnostics are best-effort */
    }
    apiFetch('/api/assets', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data) => {
        if (data && data.version) {
          setAssetMismatch(String(data.version) !== value);
        }
      })
      .catch(() => {});
  }, []);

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
      const response = await apiFetch(`/api/theme/upload?slot=${encodeURIComponent(slot)}`, {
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
    } finally {
      setBusy(false);
    }
  };

  const resetSlot = async (slot) => {
    setBusy(true);
    try {
      const response = await apiFetch('/api/theme/reset', {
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
    } finally {
      setBusy(false);
    }
  };

  const submitPassword = async () => {
    if (changing) return;
    const policy =
      next.length < 8
        ? '新密码至少 8 位'
        : !/[a-zA-Z]/.test(next)
          ? '新密码需要包含字母'
          : !/[0-9]/.test(next)
            ? '新密码需要包含数字'
            : '';
    if (policy) {
      onToast(policy);
      return;
    }
    if (next !== confirm) {
      onToast('两次输入的新密码不一致');
      return;
    }
    setChanging(true);
    try {
      const response = await apiFetch('/api/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current, next }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.ok) {
        onToast('密码已更新，下次登录请用新密码');
        setCurrent('');
        setNext('');
        setConfirm('');
      } else {
        onToast(data.error || '修改失败');
      }
    } finally {
      setChanging(false);
    }
  };

  const inputClass =
    'h-10 w-full rounded-lg bg-[#F0F1F5] px-3 text-[14px] text-[#1F2329] outline-none placeholder:text-[#999] dark:bg-[#2C2C30] dark:text-[#F2F3F5] lg:max-w-[320px]';

  return (
    <>
      <PageHeader title="设置" onOpenMenu={onOpenMenu} />
      <div className="min-h-0 flex-1 overflow-y-auto bg-[#F2F3F5] p-4 dark:bg-[#1B1B1F] lg:p-6">
        <div className="mx-auto w-full max-w-[720px] space-y-4">
          <Section title="外观" hint="全局生效，所有浏览器与 App 共用。">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[14px] text-[#1F2329] dark:text-[#F2F3F5]">深色模式</div>
                <div className="mt-0.5 text-[11px] text-[#999] dark:text-[#888]">
                  仅当前浏览器
                </div>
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
                    'absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform',
                    dark ? 'translate-x-5' : 'translate-x-0',
                  ].join(' ')}
                />
              </button>
            </div>

            <div className="mt-4">
              <div className="mb-2 text-[12px] text-[#666] dark:text-[#AAA]">聊天背景</div>
              <div
                className="h-24 w-full rounded-lg border border-[#E5E5E5] bg-[#F2F3F5] bg-cover bg-center dark:border-[#2C2C30] dark:bg-[#2C2C30]"
                style={
                  theme.background ? { backgroundImage: `url(${theme.background})` } : undefined
                }
              />
              <div className="mt-2 flex gap-2">
                <SmallButton onClick={() => chooseFile('background')} disabled={busy}>
                  上传背景
                </SmallButton>
                <SmallButton
                  ghost
                  onClick={() => resetSlot('background')}
                  disabled={busy || !theme.background}
                >
                  恢复默认
                </SmallButton>
              </div>
            </div>

            <div className="mt-4 flex gap-8 px-1">
              <div className="flex flex-col items-center gap-2">
                <Avatar url={theme.bot_avatar} fallback="A" tone="bot" size="lg" />
                <span className="text-[12px] text-[#666] dark:text-[#AAA]">机器人</span>
                <div className="flex gap-2">
                  <SmallButton onClick={() => chooseFile('bot_avatar')} disabled={busy}>
                    更换
                  </SmallButton>
                  <SmallButton
                    ghost
                    onClick={() => resetSlot('bot_avatar')}
                    disabled={busy || !theme.bot_avatar}
                  >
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
                  <SmallButton
                    ghost
                    onClick={() => resetSlot('user_avatar')}
                    disabled={busy || !theme.user_avatar}
                  >
                    默认
                  </SmallButton>
                </div>
              </div>
            </div>
            <p className="mt-3 text-[11px] leading-4 text-[#999] dark:text-[#888]">
              单会话专属头像在「聊天 → 会话设置」里改，优先级高于这里的全局头像。
            </p>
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
          </Section>

          <Section
            title="访问密码"
            hint="修改后立即生效；环境变量里的 WEBCHAT_PASSWORD 只作为初始值，不会覆盖这里的设置。"
          >
            <div className="space-y-2">
              <input
                type="password"
                value={current}
                onChange={(event) => setCurrent(event.target.value)}
                placeholder="当前密码"
                autoComplete="current-password"
                className={inputClass}
              />
              <input
                type="password"
                value={next}
                onChange={(event) => setNext(event.target.value)}
                placeholder="新密码（至少 8 位，含字母和数字）"
                autoComplete="new-password"
                className={inputClass}
              />
              <input
                type="password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                placeholder="再输一次新密码"
                autoComplete="new-password"
                className={inputClass}
              />
              <SmallButton
                onClick={submitPassword}
                disabled={changing || !current || !next}
              >
                {changing ? '保存中…' : '修改密码'}
              </SmallButton>
            </div>
          </Section>

          <Section
            title="安全"
            hint="关闭后消息在链路上是明文，只建议在完全可信的内网使用；切换后页面会自动重新加载。"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[13px] text-[#1F2329] dark:text-[#F2F3F5]">
                  传输加密
                </div>
                <div className="mt-0.5 text-[11px] text-[#999] dark:text-[#888]">
                  X25519 握手 + ChaCha20-Poly1305
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(e2e)}
                aria-label="传输加密"
                disabled={e2e === null}
                onClick={toggleE2e}
                className={[
                  'relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40',
                  e2e
                    ? 'bg-[#12B7F5] dark:bg-[#1296DB]'
                    : 'bg-[#D8D8DD] dark:bg-[#3A3A3F]',
                ].join(' ')}
              >
                <span
                  className={[
                    'absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform',
                    e2e ? 'translate-x-5' : 'translate-x-0',
                  ].join(' ')}
                />
              </button>
            </div>
          </Section>

          <Section title="关于">
            <div className="space-y-1 text-[13px] text-[#666] dark:text-[#AAA]">
              <div className="flex justify-between">
                <span>服务端版本</span>
                <span className="text-[#1F2329] dark:text-[#F2F3F5]">{version || '—'}</span>
              </div>
              {appVersion ? (
                <div className="flex justify-between">
                  <span>App 版本</span>
                  <span className="text-[#1F2329] dark:text-[#F2F3F5]">{appVersion}</span>
                </div>
              ) : null}
              <div className="flex justify-between">
                <span>授权</span>
                <span className="text-[#1F2329] dark:text-[#F2F3F5]">MIT</span>
              </div>
              {appAsset ? (
                <div className="flex justify-between gap-3">
                  <span className="shrink-0">App 内置资源</span>
                  <span
                    className={
                      assetMismatch
                        ? 'text-right text-[#E5484D]'
                        : 'text-right text-[#1F2329] dark:text-[#F2F3F5]'
                    }
                  >
                    {appAsset}
                    {assetMismatch ? '（与服务器不一致）' : ''}
                  </span>
                </div>
              ) : null}
              {diag ? (
                <div className="flex justify-between gap-3">
                  <span className="shrink-0">启动耗时</span>
                  <span className="text-right text-[#1F2329] dark:text-[#F2F3F5]">
                    {diag.pageMs >= 0 ? `页面 ${diag.pageMs}ms · ` : ''}
                    首屏 {diag.meDone ?? '—'}ms · 握手 {diag.handshakeMs ?? '—'}ms
                  </span>
                </div>
              ) : null}
              {diag && diag.intercepts ? (
                <div className="flex justify-between gap-3">
                  <span className="shrink-0">内置资源命中</span>
                  <span className="text-[#1F2329] dark:text-[#F2F3F5]">
                    {diag.intercepts} 次
                  </span>
                </div>
              ) : null}
            </div>
            {assetMismatch ? (
              <p className="mt-2 text-[11px] leading-4 text-[#E5484D]">
                服务器前端已更新，App 仍在使用内置的旧界面；更新 APK 后才会同步。
              </p>
            ) : null}
            <button
              type="button"
              onClick={onLogout}
              className="mt-4 h-10 w-full rounded-lg text-[14px] font-medium text-[#E5484D] hover:bg-[#FFF0F0] dark:hover:bg-[#3A2527] lg:max-w-[320px]"
            >
              退出登录
            </button>
          </Section>
        </div>
      </div>
    </>
  );
}
