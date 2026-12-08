import { useState } from 'react';
import { previewText } from '../lib/format';
import { splitReasoning } from '../lib/reasoning';

function Quote({ reply, isMe }) {
  return (
    <div
      className={[
        'mb-1.5 rounded-md border-l-2 px-2 py-1 text-[11px] leading-4',
        isMe
          ? 'border-white/70 bg-white/15 text-white/90'
          : 'border-[#12B7F5] bg-[#F2F3F5] text-[#666] dark:bg-[#3A3A3F] dark:text-[#AAA]',
      ].join(' ')}
    >
      <div className="truncate font-medium">{reply.sender || '引用消息'}</div>
      <div className="truncate">{reply.text || '原消息内容不可用'}</div>
    </div>
  );
}

function ImageBlock({ segment, isMe, onLightbox }) {
  if (!segment.web_url) {
    return (
      <div
        className={[
          'mt-1 inline-block rounded-md px-2 py-1 text-[11px]',
          isMe ? 'bg-white/15 text-white/80' : 'bg-black/5 text-[#888] dark:bg-white/10 dark:text-[#AAA]',
        ].join(' ')}
      >
        图片无法显示
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onLightbox(segment.web_url)}
      className="mt-1 block max-w-full overflow-hidden rounded-lg"
    >
      <img
        src={segment.web_url}
        alt={segment.alt || '图片'}
        loading="lazy"
        className="max-h-[210px] max-w-[220px] object-cover"
      />
    </button>
  );
}

function ForwardCard({ segment, isMe }) {
  const nodes = Array.isArray(segment.nodes) ? segment.nodes : [];
  return (
    <div
      className={[
        'mt-1 rounded-lg border p-2',
        isMe
          ? 'border-white/30 bg-white/10'
          : 'border-[#E5E5E5] bg-[#FAFAFA] dark:border-[#3A3A3F] dark:bg-[#333338]',
      ].join(' ')}
    >
      <div
        className={[
          'mb-1 text-[11px] font-medium',
          isMe ? 'text-white/90' : 'text-[#666] dark:text-[#AAA]',
        ].join(' ')}
      >
        {segment.title || '聊天记录'}
      </div>
      {nodes.slice(0, 8).map((node, index) => (
        <div key={index} className="truncate text-[11px] leading-5">
          <span className={isMe ? 'text-white/80' : 'text-[#12B7F5]'}>
            {node.name || '消息'}：
          </span>
          <span className={isMe ? 'text-white/80' : 'text-[#777] dark:text-[#AAA]'}>
            {previewText(node.segments) || '[消息]'}
          </span>
        </div>
      ))}
      {nodes.length > 8 ? (
        <div className={isMe ? 'text-[10px] text-white/60' : 'text-[10px] text-[#999]'}>
          共 {nodes.length} 条
        </div>
      ) : null}
    </div>
  );
}

function ReasoningBlock({ text, isMe }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className={[
        'mb-1.5 overflow-hidden rounded-md border',
        isMe
          ? 'border-white/30 bg-white/10'
          : 'border-[#E5E5E5] bg-[#F7F7F9] dark:border-[#3A3A3F] dark:bg-[#26262A]',
      ].join(' ')}
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 px-2 py-1.5 text-left"
      >
        <span className="text-[12px]">💭</span>
        <span
          className={[
            'text-[11px]',
            isMe ? 'text-white/85' : 'text-[#777] dark:text-[#AAA]',
          ].join(' ')}
        >
          思考过程
        </span>
        <span
          className={[
            'ml-auto text-[10px]',
            isMe ? 'text-white/60' : 'text-[#999] dark:text-[#888]',
          ].join(' ')}
        >
          {open ? '收起' : '展开'}
        </span>
      </button>
      {open ? (
        <div
          className={[
            'max-h-[260px] overflow-y-auto whitespace-pre-wrap break-words border-t px-2 py-1.5 text-[11px] leading-[1.6]',
            isMe
              ? 'border-white/20 text-white/75'
              : 'border-[#E5E5E5] text-[#777] dark:border-[#3A3A3F] dark:text-[#AAA]',
          ].join(' ')}
        >
          {text}
        </div>
      ) : null}
    </div>
  );
}

export default function MessageBlock({ message, isMe, onLightbox }) {
  const { reasoning, segments } = splitReasoning(
    Array.isArray(message.segments) ? message.segments : []
  );
  const reply = segments.find((segment) => segment.type === 'reply');
  const content = segments.filter((segment) => segment.type !== 'reply');
  const blocks = [];
  let inline = [];
  let key = 0;

  const flush = () => {
    if (!inline.length) return;
    blocks.push(
      <div key={'inline-' + key++} className="whitespace-pre-wrap break-words">
        {inline}
      </div>
    );
    inline = [];
  };

  for (const segment of content) {
    if (!segment || typeof segment !== 'object') continue;

    if (segment.type === 'text') {
      inline.push(
        <span key={'text-' + key++}>{segment.text || ''}</span>
      );
    } else if (segment.type === 'face') {
      inline.push(
        <span key={'face-' + key++} className="mx-0.5 inline-block align-[-2px] text-[18px] leading-none">
          {segment.emoji || '🙂'}
        </span>
      );
    } else if (segment.type === 'at') {
      inline.push(
        <span
          key={'at-' + key++}
          className={isMe ? 'text-white/90' : 'text-[#12B7F5]'}
        >
          @{segment.name || segment.qq || ''}
        </span>
      );
    } else if (segment.type === 'unsupported') {
      inline.push(
        <span
          key={'unsupported-' + key++}
          className={[
            'mx-0.5 inline-block rounded px-1.5 py-0.5 text-[11px]',
            isMe ? 'bg-white/15 text-white/80' : 'bg-black/5 text-[#888] dark:bg-white/10 dark:text-[#AAA]',
          ].join(' ')}
        >
          {segment.label || '[消息]'}
        </span>
      );
    } else if (segment.type === 'image') {
      flush();
      blocks.push(
        <ImageBlock
          key={'image-' + key++}
          segment={segment}
          isMe={isMe}
          onLightbox={onLightbox}
        />
      );
    } else if (segment.type === 'forward') {
      flush();
      blocks.push(
        <ForwardCard
          key={'forward-' + key++}
          segment={segment}
          isMe={isMe}
        />
      );
    }
  }
  flush();

  return (
    <div className="space-y-1.5 text-[15px] leading-[1.5]">
      {reasoning ? <ReasoningBlock text={reasoning} isMe={isMe} /> : null}
      {reply ? <Quote reply={reply} isMe={isMe} /> : null}
      {blocks}
      {!reasoning && !reply && blocks.length === 0 ? (
        <span className="text-[13px] opacity-60">[空消息]</span>
      ) : null}
    </div>
  );
}
