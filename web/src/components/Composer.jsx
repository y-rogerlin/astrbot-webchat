import { useEffect, useRef, useState } from 'react';
import { previewText, truncate } from '../lib/format';

const EMOJIS = [
  '😀', '😁', '😂', '🤣', '😊', '😍', '😘', '😜',
  '🤪', '😎', '🤓', '🧐', '🤔', '😴', '😪', '😮',
  '😲', '😳', '🥺', '😢', '😭', '😤', '😡', '🤯',
  '😱', '😨', '😰', '😅', '😓', '🤗', '🤭', '🤫',
  '🙄', '😏', '😒', '😞', '😔', '😟', '😕', '🙁',
  '☹️', '😣', '😖', '😫', '😩', '🥳', '🤠', '😇',
  '🙃', '😉', '😌', '😬', '🤐', '🤢', '🤮', '🤧',
  '😷', '🤒', '🤕', '👍', '👎', '👏', '🙏', '🤝',
  '💪', '👌', '✌️', '🤞', '❤️', '💔', '💯', '🔥',
  '🎉', '🎁', '🌹', '🍀', '☕', '🍺', '🍻', '🍉',
];

export default function Composer({
  onSend,
  onUploadImage,
  onToast,
  quote,
  onClearQuote,
}) {
  const [text, setText] = useState('');
  const [pending, setPending] = useState([]);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const textareaRef = useRef(null);
  const fileRef = useRef(null);
  const panelRef = useRef(null);
  const smileyRef = useRef(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = Math.max(36, Math.min(el.scrollHeight, 96)) + 'px';
  }, [text]);

  useEffect(() => {
    if (!emojiOpen) return;
    const handler = (event) => {
      if (
        panelRef.current?.contains(event.target) ||
        smileyRef.current?.contains(event.target)
      ) {
        return;
      }
      setEmojiOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [emojiOpen]);

  const canSend = text.trim().length > 0 || pending.length > 0;

  const submit = () => {
    if (!canSend) return;
    const ok = onSend({
      text: text.trim(),
      images: pending.map((item) => item.name),
      quoteId: quote?.onebot_message_id || '',
    });
    if (ok) {
      setText('');
      setPending([]);
      onClearQuote();
      setEmojiOpen(false);
    }
  };

  const addFiles = async (files) => {
    const list = Array.from(files || []).filter(
      (file) => file.type && file.type.startsWith('image/')
    );
    if (!list.length) return;
    setBusy(true);
    let count = pending.length;
    for (const file of list) {
      if (count >= 4) {
        onToast('一次最多发送 4 张图片');
        break;
      }
      const uploaded = await onUploadImage(file);
      if (uploaded) {
        setPending((prev) => [...prev, uploaded]);
        count += 1;
      }
    }
    setBusy(false);
  };

  const handlePaste = (event) => {
    const files = Array.from(event.clipboardData?.items || [])
      .filter((item) => item.type && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter(Boolean);
    if (!files.length) return;
    event.preventDefault();
    addFiles(files);
  };

  const insertEmoji = (emoji) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + emoji + text.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      const pos = start + emoji.length;
      el?.setSelectionRange(pos, pos);
    });
  };

  return (
    <footer
      className="relative shrink-0 border-t border-[#E5E5E5] bg-white px-3 pb-[calc(8px_+_env(safe-area-inset-bottom))] pt-2 dark:border-[#2C2C30] dark:bg-[#1F1F23]"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        addFiles(event.dataTransfer.files);
      }}
    >
      {emojiOpen ? (
        <div
          ref={panelRef}
          className="absolute bottom-full right-2 mb-2 w-[min(340px,calc(100vw_-_24px))] overflow-hidden rounded-xl border border-[#E5E5E5] bg-white dark:border-[#2C2C30] dark:bg-[#1F1F23]"
        >
          <div className="flex items-center justify-between border-b border-[#E5E5E5] px-3 py-2 dark:border-[#2C2C30]">
            <span className="text-[12px] text-[#666] dark:text-[#AAA]">表情</span>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="text-[12px] text-[#12B7F5]"
            >
              发送图片
            </button>
          </div>
          <div className="grid max-h-52 grid-cols-8 gap-1 overflow-y-auto p-2">
            {EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => insertEmoji(emoji)}
                className="grid h-9 place-items-center rounded-lg text-[20px] hover:bg-[#F2F3F5] dark:hover:bg-[#2C2C30]"
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {quote ? (
        <div className="mb-2 flex items-center gap-2 rounded-md border-l-2 border-[#12B7F5] bg-[#F0F1F5] px-2 py-1.5 dark:bg-[#2C2C30]">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[11px] font-medium text-[#12B7F5]">
              {quote.sender?.name || '引用'}
            </div>
            <div className="truncate text-[11px] text-[#666] dark:text-[#AAA]">
              {truncate(previewText(quote.segments), 80) || '（无文字内容）'}
            </div>
          </div>
          <button
            type="button"
            onClick={onClearQuote}
            className="grid h-6 w-6 place-items-center rounded-full text-[16px] text-[#999] hover:bg-[#E5E7EB] dark:hover:bg-[#3A3A3F]"
            aria-label="取消引用"
          >
            ×
          </button>
        </div>
      ) : null}

      {pending.length ? (
        <div className="mb-2 flex gap-2">
          {pending.map((item, index) => (
            <div key={item.name} className="relative h-12 w-12 overflow-hidden rounded-lg bg-[#F0F1F5] dark:bg-[#2C2C30]">
              <img src={item.url} alt="待发送图片" className="h-full w-full object-cover" />
              <button
                type="button"
                onClick={() =>
                  setPending((prev) => prev.filter((_, i) => i !== index))
                }
                className="absolute right-0.5 top-0.5 grid h-4 w-4 place-items-center rounded-full bg-black/60 text-[11px] leading-none text-white"
                aria-label="移除图片"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex items-end gap-2">
        <button
          ref={smileyRef}
          type="button"
          onClick={() => setEmojiOpen((value) => !value)}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#666] hover:bg-[#F0F1F5] dark:text-[#AAA] dark:hover:bg-[#2C2C30]"
          aria-label="表情"
        >
          <svg
            viewBox="0 0 24 24"
            width="22"
            height="22"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M8 14s1.5 2 4 2 4-2 4-2" />
            <line x1="9" y1="9" x2="9.01" y2="9" />
            <line x1="15" y1="9" x2="15.01" y2="9" />
          </svg>
        </button>

        <textarea
          ref={textareaRef}
          rows={1}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onPaste={handlePaste}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              submit();
            }
          }}
          maxLength={5000}
          placeholder={busy ? '图片上传中…' : '输入消息'}
          className="max-h-24 min-h-9 flex-1 resize-none rounded-lg bg-[#F0F1F5] px-3 py-2 text-[15px] leading-5 text-[#1F2329] outline-none placeholder:text-[#999] dark:bg-[#2C2C30] dark:text-[#F2F3F5]"
        />

        <button
          type="button"
          onClick={submit}
          disabled={!canSend}
          className="h-9 shrink-0 rounded-lg bg-[#12B7F5] px-4 text-[14px] font-medium text-white disabled:opacity-40 dark:bg-[#1296DB]"
        >
          发送
        </button>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp,image/bmp"
        multiple
        hidden
        onChange={(event) => {
          addFiles(event.target.files);
          event.target.value = '';
        }}
      />
    </footer>
  );
}
