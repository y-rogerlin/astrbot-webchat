import { useEffect, useRef } from 'react';
import { copyText, messageText } from '../lib/clipboard';

export default function TextSelectSheet({ message, onClose, onToast }) {
  const textRef = useRef(null);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => textRef.current?.focus(), 200);
    return () => clearTimeout(timer);
  }, [message]);

  if (!message) return null;
  const text = messageText(message.segments) || '这条消息没有可复制的文字。';

  const copySelection = async () => {
    const selection = window.getSelection()?.toString() || '';
    const value = selection.trim() || text;
    const ok = await copyText(value);
    onToast(ok ? `已复制${selection.trim() ? '选中内容' : '全文'}` : '复制失败');
    onClose?.();
  };

  return (
    <div className="fixed inset-0 z-[78] flex items-end justify-center bg-black/30" onClick={onClose}>
      <div
        className="w-full max-w-[480px] rounded-t-2xl bg-white px-4 pb-[calc(12px_+_var(--safe-bottom))] pt-2 dark:bg-[#1F1F23]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-[#E5E5E5] dark:bg-[#3A3A3F]" />
        <div className="text-[13px] font-medium text-[#1F2329] dark:text-[#F2F3F5]">
          选择文字
        </div>
        <div className="mt-1 text-[11px] text-[#999] dark:text-[#888]">
          拖动选择需要的片段，然后点「复制选中内容」
        </div>
        <div
          ref={textRef}
          tabIndex={-1}
          className="msg-selectable mt-2 max-h-[40vh] overflow-y-auto rounded-lg bg-[#F2F3F5] p-3 text-[14px] leading-6 text-[#1F2329] outline-none dark:bg-[#2C2C30] dark:text-[#F2F3F5]"
        >
          {text}
        </div>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={copySelection}
            className="h-10 flex-1 rounded-lg bg-[#12B7F5] text-[14px] font-medium text-white dark:bg-[#1296DB]"
          >
            复制选中内容
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-lg bg-[#F0F1F5] px-4 text-[14px] text-[#555] dark:bg-[#2C2C30] dark:text-[#CCC]"
          >
            取消
          </button>
        </div>
      </div>
    </div>
  );
}
