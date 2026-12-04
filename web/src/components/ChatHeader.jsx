export default function ChatHeader({
  bot,
  session,
  upstream,
  onOpenSessions,
  onOpenSettings,
}) {
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-[#E5E5E5] bg-white px-4 dark:border-[#2C2C30] dark:bg-[#1F1F23]">
      <button
        type="button"
        onClick={onOpenSessions}
        className="flex min-w-0 items-center gap-1.5 rounded-lg py-1 pr-1 text-left hover:bg-[#F2F3F5] dark:hover:bg-[#2C2C30]"
        title="切换或管理会话"
      >
        <span className="max-w-[190px] truncate text-[17px] font-semibold leading-6 text-[#1F2329] dark:text-[#F2F3F5]">
          {bot.name || 'AstrBot'}
        </span>
        <svg
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="shrink-0 text-[#999] dark:text-[#888]"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
        <span className="shrink-0 text-[11px] font-normal text-[#999] dark:text-[#888]">
          {upstream ? '在线' : '连接中'}
        </span>
      </button>
      {session && sessions_hint(session) ? (
        <span className="min-w-0 truncate text-[11px] text-[#B0B0B5] dark:text-[#777]">
          {sessions_hint(session)}
        </span>
      ) : null}
      <button
        type="button"
        onClick={onOpenSettings}
        aria-label="菜单"
        className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#333] hover:bg-[#F2F3F5] dark:text-[#DDD] dark:hover:bg-[#2C2C30]"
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
    </header>
  );
}

/** Session name is only worth showing when it differs from the bot name. */
function sessions_hint(session) {
  const name = (session.name || '').trim();
  if (!name || name === (session.bot_name || '').trim()) return '';
  return name;
}
