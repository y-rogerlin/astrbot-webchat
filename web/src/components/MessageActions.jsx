import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const RECALL_WINDOW = 60;

export function canRecall(message) {
  if (!message || message.direction !== 'user' || message.recalled) return false;
  const age = Date.now() / 1000 - Number(message.time || 0);
  return age <= RECALL_WINDOW;
}

const ICONS = {
  copy: (
    <>
      <rect x="8" y="8" width="11" height="11" rx="2.5" />
      <path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8" />
    </>
  ),
  part: (
    <>
      <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
    </>
  ),
  quote: (
    <>
      <path d="M4 5h16v11H9l-4 3v-3H4z" />
      <path d="M9 9h.01M13 9h.01" />
    </>
  ),
  recall: (
    <>
      <path d="M4 9h9a5 5 0 0 1 0 10H8" />
      <path d="M8 5l-4 4 4 4" />
    </>
  ),
  delete: (
    <>
      <path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13" />
      <path d="M10 11v5M14 11v5" />
    </>
  ),
  multi: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M8.5 12.2l2.4 2.4 4.6-5" />
    </>
  ),
};

export default function MessageActions({ state, onClose, onAction }) {
  const panelRef = useRef(null);
  const closeTimer = useRef(null);
  const [pos, setPos] = useState(null);
  const [shown, setShown] = useState(false);
  const [closing, setClosing] = useState(false);

  useLayoutEffect(() => {
    if (!state || !panelRef.current) {
      setPos(null);
      setShown(false);
      setClosing(false);
      return undefined;
    }
    const panel = panelRef.current;
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const rect = state.rect || {
      left: window.innerWidth / 2,
      width: 0,
      top: 0,
      bottom: 0,
    };
    const anchorX = rect.left + rect.width / 2;
    const left = Math.max(
      8,
      Math.min(anchorX - width / 2, window.innerWidth - width - 8)
    );
    let top = rect.top - height - 12;
    let above = true;
    if (top < 8) {
      top = rect.bottom + 12;
      above = false;
    }
    setPos({
      top,
      left,
      above,
      arrow: Math.max(14, Math.min(anchorX - left, width - 14)),
    });
    setShown(false);
    setClosing(false);
    const frame = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(frame);
  }, [state]);

  const close = useCallback(() => {
    if (closing) return;
    setClosing(true);
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => onClose?.(), 140);
  }, [closing, onClose]);

  // Close on outside click / scroll. A drag on the native selection handles does
  // not produce a click, so trimming the selection keeps the menu open.
  useEffect(() => {
    if (!state) return undefined;
    const onDocClick = (event) => {
      if (panelRef.current && panelRef.current.contains(event.target)) return;
      close();
    };
    const onScroll = () => close();
    document.addEventListener('click', onDocClick, true);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('click', onDocClick, true);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [state, close]);

  useEffect(() => () => clearTimeout(closeTimer.current), []);

  if (!state) return null;
  const { message } = state;

  const items = [
    { key: 'copy', label: '复制', icon: 'copy' },
    { key: 'select-text', label: '部分选中', icon: 'part' },
    { key: 'quote', label: '引用', icon: 'quote' },
  ];
  if (canRecall(message)) {
    items.push({ key: 'recall', label: '撤回', icon: 'recall' });
  }
  items.push({ key: 'delete', label: '删除', icon: 'delete' });
  items.push({ key: 'multi', label: '多选', icon: 'multi' });

  const choose = (key) => {
    if (closing) return;
    setClosing(true);
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => onAction(key, message), 130);
  };

  const open = shown && !closing;
  const offset = pos && pos.above ? 8 : -8;

  return (
    <div className="pointer-events-none fixed inset-0 z-[78]">
      <div
        ref={panelRef}
        style={{
          position: 'fixed',
          top: pos ? pos.top : -9999,
          left: pos ? pos.left : -9999,
          transformOrigin: pos && pos.above ? '50% 100%' : '50% 0%',
          transform: open
            ? 'scale(1) translateY(0)'
            : `scale(0.82) translateY(${offset}px)`,
          opacity: open ? 1 : 0,
          transition:
            'transform 200ms cubic-bezier(0.2, 1.05, 0.35, 1), opacity 140ms ease-out',
          willChange: 'transform, opacity',
        }}
        className="pointer-events-auto w-[min(240px,calc(100vw_-_16px))] rounded-xl bg-[#4C4C4C]/95 px-1.5 py-1.5 shadow-2xl backdrop-blur"
      >
        <div className="grid grid-cols-3">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => choose(item.key)}
              className="flex flex-col items-center gap-1 rounded-lg py-2 text-white/95 transition-colors active:bg-white/10"
            >
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {ICONS[item.icon]}
              </svg>
              <span className="text-[11px] leading-4">{item.label}</span>
            </button>
          ))}
        </div>

        <span
          style={{
            position: 'absolute',
            left: pos ? pos.arrow - 5 : 0,
            ...(pos && pos.above ? { bottom: -5 } : { top: -5 }),
            width: 10,
            height: 10,
            background: 'rgba(76,76,76,0.95)',
            transform: 'rotate(45deg)',
            borderRadius: 2,
          }}
        />
      </div>
    </div>
  );
}
