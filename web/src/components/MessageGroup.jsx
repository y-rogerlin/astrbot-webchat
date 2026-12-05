import { useEffect, useRef } from 'react';
import Avatar from './Avatar';
import MessageBlock from './MessageBlock';

// 发送人昵称与气泡上方的时间只做视觉隐藏：消息数据（direction / sender / time）
// 仍完整保存在 store 与前端 messages 中，需要时可直接恢复这一行。
export default function MessageGroup({
  group,
  isMe,
  theme,
  onQuote,
  onLightbox,
  onRetry,
  onMenu,
  menuOpen = false,
  selectMode = false,
  selected = false,
  onToggleSelect,
}) {
  const message = group.messages[0];
  const timer = useRef(null);
  const origin = useRef({ x: 0, y: 0 });
  const moved = useRef(false);
  const pressRect = useRef(null);
  const bubbleRef = useRef(null);
  const contentRef = useRef(null);

  // While the action menu is open for this message, select all of its text so
  // the native handles appear (QQ-style) and the selection can be trimmed.
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return undefined;
    if (!menuOpen) return undefined;
    el.classList.add('msg-select-all');
    try {
      el.focus({ preventScroll: true });
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection();
      if (selection) {
        selection.removeAllRanges();
        selection.addRange(range);
      }
    } catch (error) {
      /* selection is best-effort */
    }
    return () => {
      el.classList.remove('msg-select-all');
      try {
        window.getSelection()?.removeAllRanges();
      } catch (error) {
        /* ignore */
      }
    };
  }, [menuOpen]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  if (!message) return null;

  if (message.recalled) {
    const segment = (message.segments || []).find(
      (item) => item && item.type === 'recall'
    );
    const text =
      (segment && segment.text) ||
      (isMe ? '你撤回了一条消息' : '对方撤回了一条消息');
    return (
      <div className="py-2 text-center text-[11px] text-[#999] dark:text-[#888]">
        {text}
      </div>
    );
  }

  const failed = message.status === 'failed';
  const sending = message.status === 'sending';

  const bubbleClass = isMe
    ? 'bg-[#12B7F5] text-white dark:bg-[#1296DB]'
    : 'bg-white text-[#1F2329] dark:bg-[#2C2C30] dark:text-[#E5E5E5]';

  const cancelPress = () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const startPress = (event) => {
    if (selectMode) return;
    const touch = event.touches ? event.touches[0] : event;
    if (!touch) return;
    origin.current = { x: touch.clientX, y: touch.clientY };
    pressRect.current =
      bubbleRef.current?.getBoundingClientRect() ||
      event.currentTarget.getBoundingClientRect();
    moved.current = false;
    cancelPress();
    timer.current = setTimeout(() => {
      if (moved.current) return;
      // Swallow the click produced by lifting the finger, otherwise the menu
      // would close immediately after opening.
      const guard = (clickEvent) => {
        if (bubbleRef.current && bubbleRef.current.contains(clickEvent.target)) {
          clickEvent.stopPropagation();
          clickEvent.preventDefault();
        }
        document.removeEventListener('click', guard, true);
      };
      document.addEventListener('click', guard, true);
      setTimeout(() => document.removeEventListener('click', guard, true), 1500);
      onMenu?.(message, pressRect.current);
    }, 500);
  };

  const movePress = (event) => {
    if (!timer.current) return;
    const touch = event.touches ? event.touches[0] : event;
    if (!touch) return;
    if (
      Math.abs(touch.clientX - origin.current.x) > 10 ||
      Math.abs(touch.clientY - origin.current.y) > 10
    ) {
      moved.current = true;
      cancelPress();
    }
  };

  return (
    <div className="relative mt-2">
      {selectMode ? (
        <button
          type="button"
          aria-label={selected ? '取消选择' : '选择这条消息'}
          onClick={() => onToggleSelect?.(message.id)}
          className="absolute left-1 top-1/2 z-10 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full border border-[#C9C9CE] bg-white text-[13px] text-white dark:border-[#5A5A60] dark:bg-[#1F1F23]"
        >
          <span
            className={[
              'grid h-full w-full place-items-center rounded-full',
              selected ? 'bg-[#12B7F5]' : 'bg-transparent',
            ].join(' ')}
          >
            {selected ? '✓' : ''}
          </span>
        </button>
      ) : null}

      <div
        className={[
          'flex items-start gap-2',
          selectMode ? 'pl-9' : '',
          isMe ? 'flex-row-reverse' : '',
        ].join(' ')}
        onTouchStart={startPress}
        onTouchMove={movePress}
        onTouchEnd={cancelPress}
        onTouchCancel={cancelPress}
        onContextMenu={(event) => {
          event.preventDefault();
          if (!selectMode) {
            onMenu?.(
              message,
              bubbleRef.current?.getBoundingClientRect() ||
                event.currentTarget.getBoundingClientRect()
            );
          }
        }}
        onClick={() => {
          if (selectMode) onToggleSelect?.(message.id);
        }}
        onDoubleClick={() => {
          if (!selectMode) onQuote?.(message);
        }}
      >
        <Avatar
          url={isMe ? theme.user_avatar : theme.bot_avatar}
          fallback={isMe ? '我' : '机'}
          tone={isMe ? 'user' : 'bot'}
          size="md"
        />
        <div
          className={[
            'flex min-w-0 max-w-[80%] flex-col',
            isMe ? 'items-end' : 'items-start',
          ].join(' ')}
        >
          <div
            ref={bubbleRef}
            className={['relative rounded-xl px-3 py-2', bubbleClass].join(' ')}
          >
            <span
              className={
                isMe
                  ? 'absolute -right-[6px] top-3 h-0 w-0 border-y-[6px] border-y-transparent border-l-[6px] border-l-[#12B7F5] dark:border-l-[#1296DB]'
                  : 'absolute -left-[6px] top-3 h-0 w-0 border-y-[6px] border-y-transparent border-r-[6px] border-r-white dark:border-r-[#2C2C30]'
              }
            />
            <div
              ref={contentRef}
              tabIndex={-1}
              className="space-y-1.5 outline-none"
            >
              <MessageBlock
                message={message}
                isMe={isMe}
                onLightbox={onLightbox}
              />
            </div>
          </div>

          {isMe && (failed || sending) ? (
            <div className="mt-1 flex items-center gap-1 text-[10px] text-[#999]">
              {failed ? (
                <button
                  type="button"
                  onClick={() => onRetry(message.id)}
                  title="发送失败，点击重发"
                  className="grid h-5 w-5 place-items-center rounded-full bg-[#E5484D] text-[11px] font-semibold text-white"
                >
                  !
                </button>
              ) : (
                <span>发送中…</span>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
