const RECALL_WINDOW = 60;

export function canRecall(message) {
  if (!message || message.direction !== 'user' || message.recalled) return false;
  const age = Date.now() / 1000 - Number(message.time || 0);
  return age <= RECALL_WINDOW;
}

export default function MessageActions({ state, onClose, onAction }) {
  if (!state) return null;
  const { message } = state;
  const recallable = canRecall(message);

  const items = [
    { key: 'copy', label: '复制' },
    { key: 'select-text', label: '选择文字' },
    { key: 'quote', label: '引用' },
    {
      key: 'recall',
      label: recallable ? '撤回' : '撤回（超过 1 分钟）',
      disabled: !recallable,
    },
    { key: 'delete', label: '删除', danger: true },
    { key: 'multi', label: '多选' },
  ];

  return (
    <div
      className="fixed inset-0 z-[78] flex items-end justify-center bg-black/30"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[480px] rounded-t-2xl bg-white px-3 pb-[calc(12px_+_var(--safe-bottom))] pt-2 dark:bg-[#1F1F23]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-[#E5E5E5] dark:bg-[#3A3A3F]" />
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            disabled={item.disabled}
            onClick={() => {
              if (item.disabled) return;
              onAction(item.key, message);
            }}
            className={[
              'flex h-11 w-full items-center justify-center rounded-lg text-[14px]',
              item.disabled
                ? 'text-[#C9C9CE] dark:text-[#5A5A60]'
                : item.danger
                  ? 'text-[#E5484D]'
                  : 'text-[#1F2329] dark:text-[#F2F3F5]',
            ].join(' ')}
          >
            {item.label}
          </button>
        ))}
        <button
          type="button"
          onClick={onClose}
          className="mt-1 flex h-11 w-full items-center justify-center rounded-lg bg-[#F2F3F5] text-[14px] text-[#555] dark:bg-[#2C2C30] dark:text-[#CCC]"
        >
          取消
        </button>
      </div>
    </div>
  );
}
