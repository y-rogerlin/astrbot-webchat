import Avatar from './Avatar';
import MessageBlock from './MessageBlock';
import { formatTime } from '../lib/format';

export default function MessageGroup({
  group,
  isMe,
  botName,
  theme,
  showMetaTime,
  onQuote,
  onLightbox,
  onRetry,
}) {
  const failed = group.messages.find((message) => message.status === 'failed');
  const sending = group.messages.some((message) => message.status === 'sending');

  const bubbleClass = isMe
    ? 'bg-[#12B7F5] text-white dark:bg-[#1296DB]'
    : 'bg-white text-[#1F2329] dark:bg-[#2C2C30] dark:text-[#E5E5E5]';

  return (
    <div className="mt-2">
      {!isMe ? (
        <div className="mb-1 ml-[44px] text-[11px] leading-4 text-[#999] dark:text-[#888]">
          {botName}
          {showMetaTime ? ' · ' + formatTime(group.startTime) : ''}
        </div>
      ) : null}

      <div className={['flex items-start gap-2', isMe ? 'flex-row-reverse' : ''].join(' ')}>
        <Avatar
          url={isMe ? theme.user_avatar : theme.bot_avatar}
          fallback={isMe ? '我' : 'A'}
          tone={isMe ? 'user' : 'bot'}
          size="md"
        />
        <div
          className={[
            'flex min-w-0 max-w-[calc(100%_-_44px)] flex-col',
            isMe ? 'items-end' : 'items-start',
          ].join(' ')}
        >
          <div className={['relative rounded-xl px-3 py-2', bubbleClass].join(' ')}>
            <span
              className={
                isMe
                  ? 'absolute -right-[6px] top-3 h-0 w-0 border-y-[6px] border-y-transparent border-l-[6px] border-l-[#12B7F5] dark:border-l-[#1296DB]'
                  : 'absolute -left-[6px] top-3 h-0 w-0 border-y-[6px] border-y-transparent border-r-[6px] border-r-white dark:border-r-[#2C2C30]'
              }
            />
            <div className="space-y-1.5">
              {group.messages.map((message) => (
                <div
                  key={message.id}
                  onDoubleClick={() => onQuote(message)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    onQuote(message);
                  }}
                  title="双击或长按引用"
                >
                  <MessageBlock
                    message={message}
                    isMe={isMe}
                    onLightbox={onLightbox}
                  />
                </div>
              ))}
            </div>
          </div>

          {isMe && (failed || sending) ? (
            <div className="mt-1 flex items-center gap-1 text-[10px] text-[#999]">
              {failed ? (
                <button
                  type="button"
                  onClick={() => onRetry(failed.id)}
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
