import Avatar from './Avatar';
import { dayLabel, formatTime } from '../lib/format';

function listTime(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp * 1000);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return formatTime(timestamp);
  const label = dayLabel(timestamp);
  if (label === '昨天') return '昨天';
  return date.getMonth() + 1 + '/' + date.getDate();
}

export default function SessionList({ sessions, theme, onOpen, onCreate, onOpenMenu }) {
  return (
    <>
      <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-[#E5E5E5] bg-white px-3 dark:border-[#2C2C30] dark:bg-[#1F1F23] lg:h-[56px] lg:px-5">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="打开菜单"
          className="grid h-9 w-9 place-items-center rounded-full text-[#333] hover:bg-[#F2F3F5] dark:text-[#DDD] dark:hover:bg-[#2C2C30] md:hidden"
        >
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          >
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        <h1 className="text-[17px] font-semibold text-[#1F2329] dark:text-[#F2F3F5] lg:text-[18px]">
          消息
        </h1>
        <button
          type="button"
          onClick={onCreate}
          aria-label="添加会话"
          className="ml-auto grid h-8 w-8 place-items-center rounded-full text-[#333] hover:bg-[#F2F3F5] dark:text-[#DDD] dark:hover:bg-[#2C2C30]"
        >
          <svg
            viewBox="0 0 24 24"
            width="22"
            height="22"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-white dark:bg-[#1B1B1F]">
        {sessions.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-8 text-center">
            <div className="grid h-14 w-14 place-items-center rounded-full bg-[#F2F3F5] text-[24px] text-[#C9C9CE] dark:bg-[#2C2C30] dark:text-[#5A5A60]">
              💬
            </div>
            <div className="mt-1 text-[14px] text-[#666] dark:text-[#AAA]">
              还没有会话
            </div>
            <div className="text-[12px] leading-5 text-[#999] dark:text-[#888]">
              点右上角 ＋ 新建，填好 self_id 与反向 WebSocket 地址即可开始
            </div>
          </div>
        ) : (
          sessions.map((session) => {
            const preview = session.last?.text || '还没有消息';
            const unread = Number(session.unread || 0);
            return (
              <button
                key={session.id}
                type="button"
                onClick={() => onOpen(session.id)}
                className="flex w-full items-center gap-3 border-b border-[#F0F0F2] px-4 py-3 text-left transition-colors hover:bg-[#F5F6F8] dark:border-[#26262A] dark:hover:bg-[#26262A] lg:gap-3.5 lg:px-5 lg:py-4"
              >
                <div className="relative shrink-0">
                  <Avatar
                    url={session.avatar || theme?.bot_avatar || null}
                    fallback={(session.bot_name || 'A').slice(0, 1)}
                    tone="bot"
                    size="lg"
                  />
                  {session.state === 'error' ? (
                    <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#E5484D] dark:border-[#1B1B1F]" />
                  ) : session.state === 'connecting' ? (
                    <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#F5A623] dark:border-[#1B1B1F]" />
                  ) : null}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="truncate text-[15px] font-medium text-[#1F2329] dark:text-[#F2F3F5] lg:text-[16px]">
                      {session.bot_name || '机器人'}
                    </span>
                    <span className="ml-auto shrink-0 text-[11px] text-[#999] dark:text-[#888] lg:text-[12px]">
                      {listTime(session.last?.time)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2">
                    <span className="truncate text-[12px] text-[#999] dark:text-[#888] lg:text-[13px]">
                      {preview}
                    </span>
                    {unread > 0 ? (
                      <span className="ml-auto grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-[#E5484D] px-1 text-[10px] font-medium text-white">
                        {unread > 99 ? '99+' : unread}
                      </span>
                    ) : null}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </>
  );
}
