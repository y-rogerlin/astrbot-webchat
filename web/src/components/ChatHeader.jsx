import Avatar from './Avatar';

export default function ChatHeader({ bot, theme, upstream, onOpenSettings }) {
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-[#E5E5E5] bg-white px-4 dark:border-[#2C2C30] dark:bg-[#1F1F23]">
      <Avatar url={theme.bot_avatar} fallback="A" size="sm" tone="bot" />
      <div className="flex min-w-0 items-baseline gap-1.5">
        <button
          type="button"
          onClick={onOpenSettings}
          className="max-w-[190px] truncate text-left text-[17px] font-semibold leading-6 text-[#1F2329] dark:text-[#F2F3F5]"
          title="修改名称"
        >
          {bot.name || 'AstrBot'}
        </button>
        <span className="shrink-0 text-[11px] font-normal text-[#999] dark:text-[#888]">
          {upstream ? '在线' : '连接中'}
        </span>
      </div>
      <button
        type="button"
        onClick={onOpenSettings}
        aria-label="菜单"
        className="ml-auto grid h-8 w-8 place-items-center rounded-full text-[#333] hover:bg-[#F2F3F5] dark:text-[#DDD] dark:hover:bg-[#2C2C30]"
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
