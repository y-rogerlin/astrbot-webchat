const STATUS = {
  online: { dot: 'bg-[#3AC569]', text: '在线' },
  connecting: { dot: 'bg-[#F5A623]', text: '连接中' },
  error: { dot: 'bg-[#E5484D]', text: '失败' },
};

export default function ChatHeader({ bot, state, upstream, onBack, onOpenSettings }) {
  const current =
    STATUS[state] || (upstream ? STATUS.online : STATUS.connecting);
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-1 border-b border-[#E5E5E5] bg-white pl-1 pr-3 dark:border-[#2C2C30] dark:bg-[#1F1F23] lg:h-[56px] lg:pl-3">
      <button
        type="button"
        onClick={onBack}
        aria-label="返回会话列表"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#333] hover:bg-[#F2F3F5] dark:text-[#DDD] dark:hover:bg-[#2C2C30] md:hidden"
      >
        <svg
          viewBox="0 0 24 24"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </button>
      <span className="min-w-0 truncate text-[17px] font-semibold text-[#1F2329] dark:text-[#F2F3F5]">
        {bot.name || '机器人'}
      </span>
      <span className="ml-1.5 flex shrink-0 items-center gap-1.5">
        <span className={`h-2 w-2 rounded-full ${current.dot}`} />
        <span className="text-[11px] text-[#999] dark:text-[#888]">
          {current.text}
        </span>
      </span>
      <button
        type="button"
        onClick={onOpenSettings}
        aria-label="本会话设置"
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
