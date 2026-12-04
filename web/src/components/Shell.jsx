const ICONS = {
  home: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z',
  logs: 'M4 6h16M4 12h16M4 18h10',
  chat: 'M4 5h16v11H9l-4 3v-3H4z',
  gear: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 12l-2 0M22 12l-2 0M12 4l0-2M12 22l0-2M6.3 6.3L4.9 4.9M19.1 19.1l-1.4-1.4M17.7 6.3l1.4-1.4M4.9 19.1l1.4-1.4',
};

export const NAV = [
  { path: '/', label: '欢迎', icon: 'home' },
  { path: '/logs', label: '平台日志', icon: 'logs' },
  { path: '/chat', label: '聊天', icon: 'chat' },
  { path: '/settings', label: '设置', icon: 'gear' },
];

function Icon({ name }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

function NavItems({ path, onNavigate }) {
  return NAV.map((item) => {
    const active = path === item.path;
    return (
      <button
        key={item.path}
        type="button"
        onClick={() => onNavigate(item.path)}
        className={[
          'flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-[14px] transition-colors',
          active
            ? 'bg-[#E8F5FD] font-medium text-[#1296DB] dark:bg-[#1E3A47] dark:text-[#4FC3F7]'
            : 'text-[#444] hover:bg-[#F2F3F5] dark:text-[#CCC] dark:hover:bg-[#2C2C30]',
        ].join(' ')}
      >
        <Icon name={item.icon} />
        {item.label}
      </button>
    );
  });
}

export default function Shell({
  path,
  onNavigate,
  drawerOpen,
  onCloseDrawer,
  children,
}) {
  return (
    <div className="flex min-h-0 flex-1">
      <aside className="hidden w-[200px] shrink-0 flex-col border-r border-[#E5E5E5] bg-white p-2 dark:border-[#2C2C30] dark:bg-[#1F1F23] md:flex">
        <div className="px-2 pb-3 pt-2 text-[15px] font-semibold text-[#1F2329] dark:text-[#F2F3F5]">
          WebChat
        </div>
        <nav className="flex flex-col gap-1">
          <NavItems path={path} onNavigate={onNavigate} />
        </nav>
      </aside>

      {drawerOpen ? (
        <div className="fixed inset-0 z-[80] flex md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={onCloseDrawer} />
          <aside className="relative flex w-[248px] flex-col bg-white p-3 shadow-xl dark:bg-[#1F1F23]">
            <div className="flex items-center justify-between px-1 pb-3 pt-1">
              <span className="text-[15px] font-semibold text-[#1F2329] dark:text-[#F2F3F5]">
                WebChat
              </span>
              <button
                type="button"
                onClick={onCloseDrawer}
                aria-label="关闭菜单"
                className="grid h-8 w-8 place-items-center rounded-full text-[20px] text-[#999]"
              >
                ×
              </button>
            </div>
            <nav className="flex flex-col gap-1">
              <NavItems path={path} onNavigate={onNavigate} />
            </nav>
          </aside>
        </div>
      ) : null}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
