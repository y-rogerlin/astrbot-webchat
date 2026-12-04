export default function PageHeader({ title, onOpenMenu, right }) {
  return (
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
        {title}
      </h1>
      <div className="ml-auto flex items-center gap-2">{right}</div>
    </header>
  );
}
