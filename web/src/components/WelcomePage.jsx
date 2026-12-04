import PageHeader from './PageHeader';

function StatusRow({ label, value, tone = 'default' }) {
  return (
    <div className="flex items-center justify-between border-b border-[#F0F0F2] py-2.5 last:border-b-0 dark:border-[#26262A]">
      <span className="text-[13px] text-[#666] dark:text-[#AAA]">{label}</span>
      <span
        className={[
          'text-[13px] font-medium',
          tone === 'ok'
            ? 'text-[#3AC569]'
            : tone === 'bad'
              ? 'text-[#E5484D]'
              : 'text-[#1F2329] dark:text-[#F2F3F5]',
        ].join(' ')}
      >
        {value}
      </span>
    </div>
  );
}

export default function WelcomePage({
  version,
  upstream,
  sessions,
  me,
  bot,
  onOpenMenu,
  onNavigate,
}) {
  return (
    <>
      <PageHeader title="欢迎" onOpenMenu={onOpenMenu} />
      <div className="min-h-0 flex-1 overflow-y-auto bg-[#F2F3F5] p-4 dark:bg-[#1B1B1F] lg:p-6">
        <div className="mx-auto w-full max-w-[720px] space-y-4">
          <section className="rounded-xl border border-[#E5E5E5] bg-white p-4 dark:border-[#2C2C30] dark:bg-[#1F1F23] lg:p-5">
            <h2 className="text-[15px] font-semibold text-[#1F2329] dark:text-[#F2F3F5]">
              AstrBot WebChat
            </h2>
            <p className="mt-1 text-[12px] leading-5 text-[#999] dark:text-[#888]">
              网页版的 AstrBot 聊天入口，直接以 OneBot v11 反向 WebSocket 客户端身份连接，不需要 NapCat。
            </p>
            <div className="mt-3">
              <StatusRow
                label="上游连接"
                value={upstream ? '已连接' : '未连接'}
                tone={upstream ? 'ok' : 'bad'}
              />
              <StatusRow label="会话数量" value={String(sessions?.length || 0)} />
              <StatusRow
                label="当前身份"
                value={me?.id ? `${me.name}（${me.id}）` : '未选择会话'}
              />
              <StatusRow label="机器人" value={bot?.name || '—'} />
              <StatusRow label="版本" value={version || '—'} />
            </div>
          </section>

          <section className="rounded-xl border border-[#E5E5E5] bg-white p-4 dark:border-[#2C2C30] dark:bg-[#1F1F23] lg:p-5">
            <h2 className="text-[15px] font-semibold text-[#1F2329] dark:text-[#F2F3F5]">
              三步开始使用
            </h2>
            <ol className="mt-3 space-y-3">
              <li className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#12B7F5] text-[12px] font-semibold text-white">
                  1
                </span>
                <div>
                  <div className="text-[13px] font-medium text-[#1F2329] dark:text-[#F2F3F5]">
                    新建会话
                  </div>
                  <div className="text-[12px] leading-5 text-[#999] dark:text-[#888]">
                    填会话名称、机器人 self_id（QQ 号）、对端 user_id。
                  </div>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#12B7F5] text-[12px] font-semibold text-white">
                  2
                </span>
                <div>
                  <div className="text-[13px] font-medium text-[#1F2329] dark:text-[#F2F3F5]">
                    填反向 WebSocket 地址
                  </div>
                  <div className="text-[12px] leading-5 text-[#999] dark:text-[#888]">
                    同机部署填 ws://astrbot:6199/ws；跨网段填
                    ws://AstrBot主机IP:6199/ws。token 与 AstrBot 侧保持一致。
                  </div>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#12B7F5] text-[12px] font-semibold text-white">
                  3
                </span>
                <div>
                  <div className="text-[13px] font-medium text-[#1F2329] dark:text-[#F2F3F5]">
                    打开聊天
                  </div>
                  <div className="text-[12px] leading-5 text-[#999] dark:text-[#888]">
                    在「聊天」里点会话开始对话；头像、背景在「设置」里改。
                  </div>
                </div>
              </li>
            </ol>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => onNavigate('/chat')}
                className="h-9 rounded-lg bg-[#12B7F5] px-4 text-[13px] font-medium text-white dark:bg-[#1296DB]"
              >
                去聊天
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/settings')}
                className="h-9 rounded-lg bg-[#F0F1F5] px-4 text-[13px] text-[#555] dark:bg-[#2C2C30] dark:text-[#CCC]"
              >
                偏好设置
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-[#E5E5E5] bg-white p-4 dark:border-[#2C2C30] dark:bg-[#1F1F23] lg:p-5">
            <h2 className="text-[15px] font-semibold text-[#1F2329] dark:text-[#F2F3F5]">
              端口与网络
            </h2>
            <div className="mt-2 space-y-2 text-[12px] leading-5 text-[#666] dark:text-[#AAA]">
              <p>
                <code className="rounded bg-[#F2F3F5] px-1 dark:bg-[#2C2C30]">8090</code>{' '}
                网页端口，浏览器和 App 都连这里。
              </p>
              <p>
                <code className="rounded bg-[#F2F3F5] px-1 dark:bg-[#2C2C30]">6199</code>{' '}
                AstrBot 的 OneBot 反向 WS 端口，只由服务端连接，不需要在 App 里填。
              </p>
              <p>
                换网段后只需回到「聊天 → 会话设置」，把反向地址里的主机改掉，保存后立即重连，不用重建容器。
              </p>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
