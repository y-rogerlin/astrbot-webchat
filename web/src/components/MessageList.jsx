import { useEffect, useMemo, useRef, useState } from 'react';
import Avatar from './Avatar';
import MessageGroup from './MessageGroup';
import { dayKey, separatorLabel } from '../lib/format';

// 常见聊天应用惯例：跨天或间隔超过 5 分钟才插入一条居中时间线
const SEPARATOR_GAP = 5 * 60;

function TimeSeparator({ label }) {
  return (
    <div className="py-3 text-center text-[11px] text-[#999] dark:text-[#888]">
      {label}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex min-h-[62dvh] items-center justify-center text-[13px] text-[#999] dark:text-[#777]">
      开始聊天吧
    </div>
  );
}

function Typing({ theme }) {
  return (
    <div className="mt-2 flex items-start gap-2">
      <Avatar url={theme.bot_avatar} fallback="A" tone="bot" size="md" />
      <div className="rounded-xl bg-white px-3 py-2 dark:bg-[#2C2C30]">
        <div className="flex h-4 items-center gap-1">
          <span className="typing-dot h-1.5 w-1.5 rounded-full bg-[#999]" />
          <span className="typing-dot h-1.5 w-1.5 rounded-full bg-[#999]" style={{ animationDelay: '0.15s' }} />
          <span className="typing-dot h-1.5 w-1.5 rounded-full bg-[#999]" style={{ animationDelay: '0.3s' }} />
        </div>
      </div>
    </div>
  );
}

export default function MessageList({
  messages,
  theme,
  typing,
  dark,
  onQuote,
  onLightbox,
  onRetry,
  onMenu,
  menuMessageId = 0,
  selectMode = false,
  selectedIds,
  onToggleSelect,
}) {
  const groups = useMemo(
    () =>
      messages.map((message) => ({
        id: 'message-' + message.id,
        direction: message.direction,
        messages: [message],
        startTime: message.time,
        endTime: message.time,
      })),
    [messages]
  );
  const scrollRef = useRef(null);
  const contentRef = useRef(null);
  const nearBottomRef = useRef(true);
  const lastIdRef = useRef(null);
  const [showNew, setShowNew] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const last = messages[messages.length - 1];
    if (!last) return;
    const isNew = last.id !== lastIdRef.current;
    lastIdRef.current = last.id;
    if (!isNew) return;
    if (nearBottomRef.current || last.direction === 'user') {
      requestAnimationFrame(() => {
        el.scrollTop = el.scrollHeight;
      });
      setShowNew(false);
    } else {
      setShowNew(true);
    }
  }, [messages]);

  useEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    const observer = new ResizeObserver(() => {
      if (nearBottomRef.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!typing || !nearBottomRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [typing]);

  // 键盘弹起/收起会改变可视高度：原本贴底时继续贴底，避免最新消息被输入框盖住
  useEffect(() => {
    const follow = () => {
      if (!nearBottomRef.current) return;
      const el = scrollRef.current;
      if (!el) return;
      requestAnimationFrame(() => {
        el.scrollTop = el.scrollHeight;
      });
    };
    window.addEventListener('app:viewport', follow);
    return () => window.removeEventListener('app:viewport', follow);
  }, []);

  const handleScroll = (event) => {
    const el = event.currentTarget;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    nearBottomRef.current = near;
    if (near) setShowNew(false);
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    nearBottomRef.current = true;
    el.scrollTop = el.scrollHeight;
    setShowNew(false);
  };

  const items = [];
  let previousDay = null;
  let previousGroup = null;

  for (const group of groups) {
    const day = dayKey(group.startTime);
    const newDay = day !== previousDay;
    const gap = previousGroup ? group.startTime - previousGroup.endTime : Infinity;
    if (!previousGroup || newDay || gap >= SEPARATOR_GAP) {
      items.push(
        <TimeSeparator
          key={'sep-' + group.id}
          label={separatorLabel(group.startTime)}
        />
      );
    }

    items.push(
      <MessageGroup
        key={group.id}
        group={group}
        isMe={group.direction === 'user'}
        theme={theme}
        onQuote={onQuote}
        onLightbox={onLightbox}
        onRetry={onRetry}
        onMenu={onMenu}
        menuOpen={menuMessageId === group.messages[0].id}
        selectMode={selectMode}
        selected={Boolean(selectedIds && selectedIds.has(group.messages[0].id))}
        onToggleSelect={onToggleSelect}
      />
    );

    previousDay = day;
    previousGroup = group;
  }

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-[#F2F3F5] dark:bg-[#1B1B1F]">
      {theme.background ? (
        <div
          className="pointer-events-none absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: 'url(' + theme.background + ')' }}
        />
      ) : null}
      {theme.background && dark ? (
        <div className="pointer-events-none absolute inset-0 bg-black/35" />
      ) : null}

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="relative h-full overflow-y-auto px-3 pb-3 pt-1"
      >
        <div ref={contentRef} className="min-h-full">
          {groups.length === 0 ? <EmptyState /> : items}
          {typing ? <Typing theme={theme} /> : null}
          <div className="h-1" />
        </div>
      </div>

      {showNew ? (
        <button
          type="button"
          onClick={scrollToBottom}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-[#12B7F5] px-3 py-1 text-[11px] text-white dark:bg-[#1296DB]"
        >
          有新消息
        </button>
      ) : null}
    </div>
  );
}
